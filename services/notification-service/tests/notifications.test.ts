import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { NotificationRepository } from "../src/db/notificationRepository";
import { OrderEventConsumer } from "../src/messaging/eventConsumer";
import type { OrderCreatedEvent } from "../src/types";

describe("notification-service", () => {
  let repository: NotificationRepository;
  let consumer: OrderEventConsumer;

  beforeEach(() => {
    repository = new NotificationRepository(":memory:");
    consumer = new OrderEventConsumer("amqp://localhost:5672", "order.created", repository);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    repository.close();
  });

  it("GET /health returns 200 OK with service status", async () => {
    const app = createApp({ repository, isBrokerConnected: () => true });

    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "ok",
      service: "notification-service",
      database: "up",
      broker_connected: true,
    });
    expect(res.headers["x-correlation-id"]).toBeTruthy();
  });

  it("consumes order.created event, persists notification, and logs correlation_id", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const event: OrderCreatedEvent = {
      order_id: 101,
      user_id: "user1",
      menu_id: 1,
      menu_name: "Nasi Goreng Kampus",
      quantity: 2,
      total_price: 30000,
      status: "CREATED",
      degraded: false,
      correlation_id: "corr-test-101",
      created_at: "2026-12-09T08:00:00Z",
    };

    const stored = consumer.processRawEvent(JSON.stringify(event));
    expect(stored.order_id).toBe(101);
    expect(stored.correlation_id).toBe("corr-test-101");

    const app = createApp({ repository });
    const listRes = await request(app)
      .get("/notifications")
      .set("X-Correlation-ID", "corr-req-202");

    expect(listRes.status).toBe(200);
    expect(listRes.headers["x-correlation-id"]).toBe("corr-req-202");
    expect(listRes.body.total).toBe(1);
    expect(listRes.body.data[0]).toMatchObject({
      order_id: 101,
      user_id: "user1",
      menu_name: "Nasi Goreng Kampus",
      correlation_id: "corr-test-101",
    });

    const loggedLines = stdoutSpy.mock.calls.map((call) => JSON.parse(String(call[0])));
    expect(loggedLines.some((entry) => entry.correlation_id === "corr-test-101")).toBe(true);
    expect(loggedLines.some((entry) => entry.correlation_id === "corr-req-202")).toBe(true);
  });

  it("returns RFC 9457 Problem Details for missing notification or unknown endpoint", async () => {
    const app = createApp({ repository });

    const missingRes = await request(app)
      .get("/notifications/999")
      .set("X-Correlation-ID", "corr-404");

    expect(missingRes.status).toBe(404);
    expect(missingRes.headers["content-type"]).toContain("application/problem+json");
    expect(missingRes.body).toMatchObject({
      type: "https://kantinkampus.local/errors/not-found",
      title: "Not Found",
      status: 404,
      correlation_id: "corr-404",
    });

    const unknownRes = await request(app).get("/unknown-route");
    expect(unknownRes.status).toBe(404);
    expect(unknownRes.headers["content-type"]).toContain("application/problem+json");
    expect(unknownRes.body.type).toBe("https://kantinkampus.local/errors/not-found");
  });

  it("rejects non-numeric notification id with 400 validation-error RFC 9457", async () => {
    const app = createApp({ repository });

    const invalidRes = await request(app)
      .get("/notifications/12abc")
      .set("X-Correlation-ID", "corr-400");

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.headers["content-type"]).toContain("application/problem+json");
    expect(invalidRes.body).toMatchObject({
      type: "https://kantinkampus.local/errors/validation-error",
      title: "Validation Error",
      status: 400,
      correlation_id: "corr-400",
    });
  });
});
