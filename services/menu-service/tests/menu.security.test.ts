import { randomBytes } from "node:crypto";
import jwt, { type JwtPayload } from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { MenuRepository } from "../src/db/menuRepository";

const TEST_JWT_SECRET = randomBytes(32).toString("hex");
const TEST_WRONG_SECRET = randomBytes(32).toString("hex");
const TEST_USER_PASSWORD = randomBytes(12).toString("hex");
const TEST_ADMIN_PASSWORD = randomBytes(12).toString("hex");

function assertProblemDetails(
  res: request.Response,
  expectedStatus: number,
  expectedCode: string
): void {
  expect(res.status).toBe(expectedStatus);
  expect(res.headers["content-type"]).toContain("application/problem+json");
  expect(res.body).toMatchObject({
    type: `https://kantinkampus.local/errors/${expectedCode}`,
    status: expectedStatus,
  });
  expect(typeof res.body.title).toBe("string");
  expect(typeof res.body.detail).toBe("string");
  expect(typeof res.body.instance).toBe("string");
}

describe("menu-service security & API tests", () => {
  let repository: MenuRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    repository = new MenuRepository({
      dbPath: ":memory:",
      seedSampleMenus: true,
      seedAccounts: [
        { username: "user1", password: TEST_USER_PASSWORD, role: "user" },
        { username: "admin1", password: TEST_ADMIN_PASSWORD, role: "admin" },
      ],
    });
    app = createApp({
      repository,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresInSeconds: 3600,
    });
  });

  afterEach(() => {
    repository.close();
  });

  it("1. GET /health returns 200 with service menu-service and database up", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("menu-service");
    expect(res.body.database).toBe("up");
    expect(typeof res.body.timestamp).toBe("string");
  });

  it("2. GET /menus returns seeded menus (>= 4) starting with Nasi Goreng Kampus", async () => {
    const res = await request(app).get("/menus");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.total).toBeGreaterThanOrEqual(4);
    expect(res.body.data[0]).toEqual({
      id: 1,
      name: "Nasi Goreng Kampus",
      price: 15000,
      available: true,
    });
  });

  it("3. GET /menus/1 returns exact top-level MenuItem contract expected by order-service", async () => {
    const res = await request(app).get("/menus/1");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 1,
      name: "Nasi Goreng Kampus",
      price: 15000,
      available: true,
    });
  });

  it("4. GET /menus/999 returns 404 RFC 9457 Problem Details", async () => {
    const res = await request(app).get("/menus/999");
    assertProblemDetails(res, 404, "not-found");
  });

  it("5. GET /menus/abc returns 400 validation-error RFC 9457 Problem Details", async () => {
    const res = await request(app).get("/menus/abc");
    assertProblemDetails(res, 400, "validation-error");
  });

  it("6. POST /login succeeds for seeded user and admin with verifiable HS256 JWT (sub & role)", async () => {
    const userRes = await request(app)
      .post("/login")
      .send({ username: "user1", password: TEST_USER_PASSWORD });

    expect(userRes.status).toBe(200);
    expect(userRes.body.token_type).toBe("Bearer");
    expect(userRes.body.expires_in).toBe(3600);
    expect(userRes.body.user).toEqual({ username: "user1", role: "user" });

    const decodedUser = jwt.verify(userRes.body.access_token, TEST_JWT_SECRET, {
      algorithms: ["HS256"],
    }) as JwtPayload;
    expect(decodedUser.sub).toBe("user1");
    expect(decodedUser.role).toBe("user");

    const adminRes = await request(app)
      .post("/login")
      .send({ username: "admin1", password: TEST_ADMIN_PASSWORD });

    expect(adminRes.status).toBe(200);
    expect(adminRes.body.user).toEqual({ username: "admin1", role: "admin" });

    const decodedAdmin = jwt.verify(adminRes.body.access_token, TEST_JWT_SECRET, {
      algorithms: ["HS256"],
    }) as JwtPayload;
    expect(decodedAdmin.sub).toBe("admin1");
    expect(decodedAdmin.role).toBe("admin");
  });

  it("7. POST /login rejects wrong password (401) and missing fields (400) in RFC 9457", async () => {
    const badPasswordRes = await request(app)
      .post("/login")
      .send({ username: "user1", password: "wrong-password-attempt" });
    assertProblemDetails(badPasswordRes, 401, "unauthorized");

    const missingFieldsRes = await request(app)
      .post("/login")
      .send({ username: "user1" });
    assertProblemDetails(missingFieldsRes, 400, "validation-error");
  });

  it("8. POST /menus without Authorization header returns 401 RFC 9457", async () => {
    const res = await request(app)
      .post("/menus")
      .send({ name: "Bakso Urat", price: 17000, available: true });
    assertProblemDetails(res, 401, "unauthorized");
  });

  it("9. POST /menus with invalid or tampered JWT returns 401 RFC 9457", async () => {
    const tamperedToken = jwt.sign({ sub: "admin1", role: "admin" }, TEST_WRONG_SECRET, {
      algorithm: "HS256",
      expiresIn: "1h",
    });

    const invalidRes = await request(app)
      .post("/menus")
      .set("Authorization", `Bearer ${tamperedToken}`)
      .send({ name: "Bakso Urat", price: 17000 });
    assertProblemDetails(invalidRes, 401, "unauthorized");

    const malformedRes = await request(app)
      .post("/menus")
      .set("Authorization", "Bearer not-a-jwt")
      .send({ name: "Bakso Urat", price: 17000 });
    assertProblemDetails(malformedRes, 401, "unauthorized");
  });

  it("10. POST /menus with user role token returns 403 forbidden RFC 9457", async () => {
    const loginRes = await request(app)
      .post("/login")
      .send({ username: "user1", password: TEST_USER_PASSWORD });

    const res = await request(app)
      .post("/menus")
      .set("Authorization", `Bearer ${loginRes.body.access_token}`)
      .send({ name: "Bakso Urat", price: 17000 });

    assertProblemDetails(res, 403, "forbidden");
  });

  it("11. POST /menus with admin role token returns 201 and persists item to SQLite", async () => {
    const loginRes = await request(app)
      .post("/login")
      .send({ username: "admin1", password: TEST_ADMIN_PASSWORD });

    const createRes = await request(app)
      .post("/menus")
      .set("Authorization", `Bearer ${loginRes.body.access_token}`)
      .send({ name: "Bakso Urat Kampus", price: 17000, available: true });

    expect(createRes.status).toBe(201);
    expect(createRes.body).toMatchObject({
      name: "Bakso Urat Kampus",
      price: 17000,
      available: true,
    });
    expect(typeof createRes.body.id).toBe("number");

    const detailRes = await request(app).get(`/menus/${createRes.body.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body).toEqual(createRes.body);
  });

  it("12. POST /menus with invalid body or malformed JSON returns 400 RFC 9457", async () => {
    const loginRes = await request(app)
      .post("/login")
      .send({ username: "admin1", password: TEST_ADMIN_PASSWORD });

    const invalidPayloadRes = await request(app)
      .post("/menus")
      .set("Authorization", `Bearer ${loginRes.body.access_token}`)
      .send({ name: "", price: -500 });
    assertProblemDetails(invalidPayloadRes, 400, "validation-error");

    const malformedJsonRes = await request(app)
      .post("/menus")
      .set("Authorization", `Bearer ${loginRes.body.access_token}`)
      .set("Content-Type", "application/json")
      .send("{invalid-json");
    assertProblemDetails(malformedJsonRes, 400, "validation-error");
  });

  it("13. X-Correlation-ID is echoed and included in RFC 9457 responses; unknown routes return 404 RFC 9457", async () => {
    const correlationId = "corr-sec-test-001";
    const notFoundRouteRes = await request(app)
      .get("/unknown-route")
      .set("X-Correlation-ID", correlationId);

    expect(notFoundRouteRes.headers["x-correlation-id"]).toBe(correlationId);
    assertProblemDetails(notFoundRouteRes, 404, "not-found");
    expect(notFoundRouteRes.body.correlation_id).toBe(correlationId);
  });

  it("14. Stored user passwords use salted scrypt hash and never plaintext", () => {
    const userRecord = repository.findUserByUsername("user1");
    expect(userRecord).not.toBeNull();
    expect(userRecord!.password_hash).not.toContain(TEST_USER_PASSWORD);
    const parts = userRecord!.password_hash.split(":");
    expect(parts.length).toBe(2);
    expect(parts[0].length).toBe(32);
    expect(parts[1].length).toBe(128);
  });
});
