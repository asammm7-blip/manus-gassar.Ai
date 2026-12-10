import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

const database = vi.hoisted(() => ({
  createAuthSession: vi.fn(),
  isAuthSessionActive: vi.fn(),
  revokeAuthSession: vi.fn(),
}));

vi.mock("../server/db", () => database);

const testSecret = "gassar-auth-session-test-secret-at-least-32-bytes";
const testAppId = "gassar-auth-session-test-app";
let sdk: (typeof import("../server/_core/sdk"))["sdk"];

beforeAll(async () => {
  vi.stubEnv("JWT_SECRET", testSecret);
  vi.stubEnv("VITE_APP_ID", testAppId);
  const sdkModule = await import("../server/_core/sdk");
  sdk = sdkModule.sdk;
});

afterAll(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  database.createAuthSession.mockReset().mockResolvedValue(undefined);
  database.isAuthSessionActive.mockReset().mockResolvedValue(true);
  database.revokeAuthSession.mockReset().mockResolvedValue(undefined);
});

async function signFixture(payload: Record<string, unknown>, includeExpiration = true) {
  const builder = new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setJti("fixture-session-jti");
  if (includeExpiration) builder.setExpirationTime(Math.floor(Date.now() / 1000) + 60);
  return builder.sign(new TextEncoder().encode(testSecret));
}

describe("persistent auth sessions", () => {
  it("extracts bearer tokens first and falls back to the session cookie", () => {
    const bearerRequest = {
      headers: { authorization: "Bearer mobile-session", cookie: "app_session_id=web-session" },
    } as import("express").Request;
    const cookieRequest = {
      headers: { cookie: "app_session_id=web-session" },
    } as import("express").Request;

    expect(sdk.getSessionTokenFromRequest(bearerRequest)).toBe("mobile-session");
    expect(sdk.getSessionTokenFromRequest(cookieRequest)).toBe("web-session");
  });

  it("records a session, accepts a blank optional name, then rejects it after revocation", async () => {
    const token = await sdk.createSessionToken("user-fixture", { name: "" });
    const saved = database.createAuthSession.mock.calls[0]?.[0];

    expect(saved).toMatchObject({ openId: "user-fixture", expiresAt: expect.any(Date) });
    expect(saved.jti).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.stringify(saved)).not.toContain(token);
    expect(await sdk.verifySession(token)).toEqual({
      openId: "user-fixture",
      appId: testAppId,
      name: "",
    });

    await sdk.revokeSessionToken(token);
    expect(database.revokeAuthSession).toHaveBeenCalledWith(saved.jti, "user-fixture");
    database.isAuthSessionActive.mockResolvedValue(false);
    expect(await sdk.verifySession(token)).toBeNull();
  });

  it("fails closed when a validly signed token has no persistent session record", async () => {
    const token = await sdk.createSessionToken("user-fixture");
    database.isAuthSessionActive.mockResolvedValue(false);

    expect(await sdk.verifySession(token)).toBeNull();
  });

  it("rejects a JWT that does not contain a numeric expiration claim", async () => {
    const token = await signFixture({ openId: "user-fixture", appId: testAppId, name: "User" }, false);

    expect(await sdk.verifySession(token)).toBeNull();
    expect(database.isAuthSessionActive).not.toHaveBeenCalled();
  });

  it("rejects a token issued for a different appId", async () => {
    const token = await signFixture({ openId: "user-fixture", appId: "wrong-app", name: "User" });

    expect(await sdk.verifySession(token)).toBeNull();
    expect(database.isAuthSessionActive).not.toHaveBeenCalled();
  });

  it("does not return a token if durable session creation fails", async () => {
    database.createAuthSession.mockRejectedValue(new Error("database unavailable"));

    await expect(sdk.createSessionToken("user-fixture")).rejects.toThrow("database unavailable");
  });
});
