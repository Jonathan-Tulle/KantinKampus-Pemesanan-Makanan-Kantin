import { randomBytes } from "node:crypto";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { context, propagation, trace } from "@opentelemetry/api";
import { core, node, tracing } from "@opentelemetry/sdk-node";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { MenuClient } from "../src/clients/menuClient";
import { OrderRepository } from "../src/db/orderRepository";
import type { OrderEventPublisher } from "../src/messaging/eventPublisher";
import { CircuitBreaker } from "../src/resilience/circuitBreaker";
import type { MenuItem, OrderCreatedEvent, UserRole } from "../src/types";

const TEST_SIGNING_KEY = randomBytes(32).toString("hex");

function issueToken(sub: string, role: UserRole): string {
  return jwt.sign({ sub, role }, TEST_SIGNING_KEY, {
    algorithm: "HS256",
    expiresIn: "1h",
  });
}

class SpyEventPublisher implements OrderEventPublisher {
  public readonly events: OrderCreatedEvent[] = [];

  public async publishOrderCreated(event: OrderCreatedEvent): Promise<boolean> {
    this.events.push(event);
    return true;
  }

  public async close(): Promise<void> {
    return;
  }
}

interface MockMenuServerState {
  menus: Map<number, MenuItem>;
  delayMs: number;
  force500: boolean;
  receivedCorrelationIds: string[];
  receivedTraceparents: string[];
  hitCount: number;
}

function startMockMenuServer(state: MockMenuServerState, port = 0): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      state.hitCount += 1;
      const corr = req.headers["x-correlation-id"];
      if (typeof corr === "string") {
        state.receivedCorrelationIds.push(corr);
      }
      const tp = req.headers["traceparent"];
      if (typeof tp === "string") {
        state.receivedTraceparents.push(tp);
      }

      const respond = () => {
        if (state.force500) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "mock internal error" }));
          return;
        }

        const match = /^\/menus\/(\d+)$/.exec(req.url || "");
        if (!match) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "not found" }));
          return;
        }

        const id = Number.parseInt(match[1], 10);
        const menu = state.menus.get(id);
        if (!menu) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "menu not found" }));
          return;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(menu));
      };

      if (state.delayMs > 0) {
        setTimeout(respond, state.delayMs);
      } else {
        respond();
      }
    });

    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function stopServer(server: Server | null): Promise<void> {
  if (!server || !server.listening) return Promise.resolve();
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

describe("order-service integration tests", () => {
  let mockServer: Server | null = null;
  let mockPort = 0;
  let mockState: MockMenuServerState;
  let repository: OrderRepository;
  let publisher: SpyEventPublisher;
  let circuitBreaker: CircuitBreaker;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    mockState = {
      menus: new Map<number, MenuItem>([
        [1, { id: 1, name: "Nasi Goreng Kampus", price: 15000, available: true }],
        [2, { id: 2, name: "Es Teh Manis", price: 5000, available: false }],
      ]),
      delayMs: 0,
      force500: false,
      receivedCorrelationIds: [],
      receivedTraceparents: [],
      hitCount: 0,
    };

    mockServer = await startMockMenuServer(mockState);
    mockPort = (mockServer.address() as AddressInfo).port;

    repository = new OrderRepository(":memory:", false);
    publisher = new SpyEventPublisher();
    circuitBreaker = new CircuitBreaker({
      failureThreshold: 2,
      resetTimeoutMs: 120,
    });

    const menuClient = new MenuClient({
      baseUrl: `http://127.0.0.1:${mockPort}`,
      timeoutMs: 250,
      maxRetries: 1,
      retryDelayMs: 20,
      circuitBreaker,
    });

    app = createApp({
      repository,
      menuClient,
      circuitBreaker,
      eventPublisher: publisher,
      jwtSecret: TEST_SIGNING_KEY,
    });
  });

  afterEach(async () => {
    await stopServer(mockServer);
    mockServer = null;
    repository.close();
  });

  it("exposes /health with database and circuit breaker status", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("order-service");
    expect(res.body.database).toBe("up");
    expect(res.body.circuit_breaker.state).toBe("CLOSED");
  });

  it("handles happy-path POST /orders (B -> A REST, correlation ID, DB, and order.created event)", async () => {
    const userToken = issueToken("user1", "user");

    const createRes = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .set("X-Correlation-ID", "corr-happy-001")
      .send({ menu_id: 1, quantity: 2, notes: "Pedas sedang" });

    expect(createRes.status).toBe(201);
    expect(createRes.headers["x-correlation-id"]).toBe("corr-happy-001");
    expect(createRes.headers["x-fallback-used"]).toBe("false");
    expect(createRes.body.data).toMatchObject({
      user_id: "user1",
      menu_id: 1,
      menu_name: "Nasi Goreng Kampus",
      quantity: 2,
      unit_price: 15000,
      total_price: 30000,
      status: "CREATED",
      menu_source: "live",
      degraded: false,
      correlation_id: "corr-happy-001",
    });

    // Pastikan correlation ID ikut dikirim ke menu-service
    expect(mockState.receivedCorrelationIds).toContain("corr-happy-001");

    // Event order.created ikut terbit sesuai payload kontrak
    expect(publisher.events).toHaveLength(1);
    expect(publisher.events[0]).toMatchObject({
      order_id: createRes.body.data.id,
      user_id: "user1",
      menu_id: 1,
      total_price: 30000,
      status: "CREATED",
      degraded: false,
      correlation_id: "corr-happy-001",
    });

    // Cek read detail pesanan
    const detailRes = await request(app)
      .get(`/orders/${createRes.body.data.id}`)
      .set("Authorization", `Bearer ${userToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.menu_name).toBe("Nasi Goreng Kampus");
  });

  it("returns RFC 9457 404 when menu does not exist without tripping circuit breaker", async () => {
    const userToken = issueToken("user1", "user");

    const res = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 999, quantity: 1 });

    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.body).toMatchObject({
      type: "https://kantinkampus.local/errors/not-found",
      title: "Not Found",
      status: 404,
      instance: "/orders",
    });
    expect(circuitBreaker.getSnapshot().state).toBe("CLOSED");
    expect(circuitBreaker.getSnapshot().failureCount).toBe(0);
  });

  it("activates fallback + circuit breaker when Service A stops and auto-recovers when restarted", async () => {
    const userToken = issueToken("user1", "user");

    // Matikan mock menu-service
    await stopServer(mockServer);
    mockServer = null;

    // Gagal pertama: retry lalu masuk fallback, state masih CLOSED
    const degraded1 = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 1, quantity: 2 });
    expect(degraded1.status).toBe(202);
    expect(degraded1.headers["x-fallback-used"]).toBe("true");
    expect(degraded1.body.data).toMatchObject({
      menu_id: 1,
      menu_name: "Menu #1 (Menunggu Verifikasi)",
      total_price: 0,
      status: "PENDING_VERIFICATION",
      menu_source: "fallback",
      degraded: true,
    });

    // Gagal kedua: circuit breaker berubah ke OPEN
    const degraded2 = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 3, quantity: 1 });
    expect(degraded2.status).toBe(202);
    expect(degraded2.headers["x-circuit-breaker-state"]).toBe("OPEN");
    expect(degraded2.body.data.menu_source).toBe("fallback");

    // Request ketiga saat OPEN langsung fallback tanpa nembak menu-service
    const hitsBeforeOpenCall = mockState.hitCount;
    const degraded3 = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 1, quantity: 1 });
    expect(degraded3.status).toBe(202);
    expect(degraded3.body.fallback_reason).toBe("circuit_breaker_open");
    expect(mockState.hitCount).toBe(hitsBeforeOpenCall);

    // Hidupkan ulang menu-service di port yang sama dan tunggu resetTimeoutMs
    mockServer = await startMockMenuServer(mockState, mockPort);
    await new Promise((resolve) => setTimeout(resolve, 160));

    // Request berikutnya otomatis probe HALF_OPEN lalu pulih ke CLOSED
    const recovered = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 1, quantity: 1 });
    expect(recovered.status).toBe(201);
    expect(recovered.headers["x-fallback-used"]).toBe("false");
    expect(recovered.headers["x-circuit-breaker-state"]).toBe("CLOSED");
    expect(recovered.body.data.menu_source).toBe("live");
    expect(circuitBreaker.getSnapshot().state).toBe("CLOSED");
  });

  it("handles slow upstream timeout via AbortController + retry + fallback", async () => {
    const userToken = issueToken("user1", "user");
    mockState.delayMs = 500; // sengaja lebih lama dari timeoutMs=250

    const res = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 1, quantity: 1 });

    expect(res.status).toBe(202);
    expect(res.headers["x-fallback-used"]).toBe("true");
    expect(res.body.fallback_reason).toContain("timeout_after_250ms");
    expect(mockState.hitCount).toBe(2); // 1 percobaan awal + 1 retry
  });

  it("enforces JWT authentication, RBAC roles, ownership, and RFC 9457 error format", async () => {
    const userToken = issueToken("user1", "user");
    const otherUserToken = issueToken("user2", "user");
    const adminToken = issueToken("admin1", "admin");

    // Tanpa token harus 401 RFC 9457
    const noAuthRes = await request(app).post("/orders").send({ menu_id: 1, quantity: 1 });
    expect(noAuthRes.status).toBe(401);
    expect(noAuthRes.headers["content-type"]).toContain("application/problem+json");
    expect(noAuthRes.body).toMatchObject({
      type: "https://kantinkampus.local/errors/unauthorized",
      status: 401,
    });

    // Token rusak harus 401 RFC 9457
    const badTokenRes = await request(app)
      .get("/orders")
      .set("Authorization", "Bearer invalid.jwt.token");
    expect(badTokenRes.status).toBe(401);
    expect(badTokenRes.headers["content-type"]).toContain("application/problem+json");

    // Buat pesanan atas nama user1
    const created = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: 1, quantity: 1 });
    expect(created.status).toBe(201);
    const orderId = created.body.data.id as number;

    // User lain tidak boleh membaca order milik user1
    const otherRead = await request(app)
      .get(`/orders/${orderId}`)
      .set("Authorization", `Bearer ${otherUserToken}`);
    expect(otherRead.status).toBe(403);
    expect(otherRead.headers["content-type"]).toContain("application/problem+json");

    // Role user tidak boleh mengubah status order
    const userPatch = await request(app)
      .patch(`/orders/${orderId}/status`)
      .set("Authorization", `Bearer ${userToken}`)
      .send({ status: "PREPARING" });
    expect(userPatch.status).toBe(403);
    expect(userPatch.headers["content-type"]).toContain("application/problem+json");
    expect(userPatch.body).toMatchObject({
      type: "https://kantinkampus.local/errors/forbidden",
      status: 403,
    });

    // Role admin boleh mengubah status order
    const adminPatch = await request(app)
      .patch(`/orders/${orderId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "READY" });
    expect(adminPatch.status).toBe(200);
    expect(adminPatch.body.data.status).toBe("READY");

    // Admin melihat semua order, user2 hanya melihat miliknya (0)
    const adminList = await request(app)
      .get("/orders")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.total).toBe(1);

    const otherList = await request(app)
      .get("/orders")
      .set("Authorization", `Bearer ${otherUserToken}`);
    expect(otherList.status).toBe(200);
    expect(otherList.body.total).toBe(0);

    // Input tidak valid harus 400 RFC 9457
    const badInput = await request(app)
      .post("/orders")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ menu_id: -1, quantity: 0 });
    expect(badInput.status).toBe(400);
    expect(badInput.headers["content-type"]).toContain("application/problem+json");
    expect(badInput.body).toMatchObject({
      type: "https://kantinkampus.local/errors/validation-error",
      status: 400,
    });
  });

  it("propagates W3C traceparent header and records client span on B -> A calls", async () => {
    const exporter = new tracing.InMemorySpanExporter();
    const provider = new node.NodeTracerProvider({
      spanProcessors: [new tracing.SimpleSpanProcessor(exporter)],
    });
    provider.register({
      propagator: new core.W3CTraceContextPropagator(),
    });

    try {
      const userToken = issueToken("user1", "user");
      const res = await request(app)
        .post("/orders")
        .set("Authorization", `Bearer ${userToken}`)
        .set("X-Correlation-ID", "corr-trace-001")
        .send({ menu_id: 1, quantity: 1 });

      expect(res.status).toBe(201);
      expect(mockState.receivedTraceparents).toHaveLength(1);

      const traceparent = mockState.receivedTraceparents[0];
      expect(traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);

      const spans = exporter.getFinishedSpans();
      const clientSpan = spans.find((s) => s.name === "HTTP GET menu-service/menus/:id");
      expect(clientSpan).toBeDefined();
      expect(clientSpan?.attributes["http.response.status_code"]).toBe(200);
      expect(traceparent.split("-")[1]).toBe(clientSpan?.spanContext().traceId);
    } finally {
      await provider.shutdown();
      trace.disable();
      propagation.disable();
      context.disable();
    }
  });
});
