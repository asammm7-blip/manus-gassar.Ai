import express from "express";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dependencies = vi.hoisted(() => ({
  sdk: {
    exchangeCodeForToken: vi.fn(),
    getUserInfo: vi.fn(),
    createSessionToken: vi.fn(),
    revokeRequestSession: vi.fn(),
    authenticateRequest: vi.fn(),
  },
  getUserByOpenId: vi.fn(),
  upsertUser: vi.fn(),
}));

vi.mock("../server/_core/sdk", () => ({ sdk: dependencies.sdk }));
vi.mock("../server/db", () => ({
  getUserByOpenId: dependencies.getUserByOpenId,
  upsertUser: dependencies.upsertUser,
}));
vi.mock("../server/_core/cookies", () => ({
  getSessionCookieOptions: () => ({ httpOnly: true, path: "/" }),
}));

import { registerOAuthRoutes } from "../server/_core/oauth";

let server: Server;
let baseUrl: string;

describe("OAuth mobile exchange route", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const signedInAt = new Date("2026-12-11T00:00:00.000Z");
    dependencies.sdk.exchangeCodeForToken.mockResolvedValue({ accessToken: "provider-token-fixture" });
    dependencies.sdk.getUserInfo.mockResolvedValue({
      openId: "provider-user-fixture",
      name: "Test User",
      email: "test@example.test",
      loginMethod: "google",
    });
    dependencies.sdk.createSessionToken.mockResolvedValue("session-token-fixture");
    dependencies.sdk.revokeRequestSession.mockResolvedValue(undefined);
    dependencies.getUserByOpenId.mockResolvedValue({
      id: 7,
      openId: "provider-user-fixture",
      name: "Test User",
      email: "test@example.test",
      loginMethod: "google",
      lastSignedIn: signedInAt,
    });
    dependencies.upsertUser.mockResolvedValue(undefined);

    const app = express();
    app.use(express.json());
    registerOAuthRoutes(app);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not determine test server port");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it("accepts POST body values and marks the response non-cacheable", async () => {
    const response = await fetch(`${baseUrl}/api/oauth/mobile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "code-fixture", state: "state-fixture" }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await response.json()).toMatchObject({ app_session_id: "session-token-fixture" });
    expect(dependencies.sdk.exchangeCodeForToken).toHaveBeenCalledWith("code-fixture", "state-fixture");
  });

  it("rejects the legacy GET exchange so secrets cannot return to query strings", async () => {
    const response = await fetch(`${baseUrl}/api/oauth/mobile?code=code-fixture&state=state-fixture`);

    expect(response.status).toBe(404);
    expect(dependencies.sdk.exchangeCodeForToken).not.toHaveBeenCalled();
  });

  it("revokes the request session and clears its cookie on logout", async () => {
    const response = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(dependencies.sdk.revokeRequestSession).toHaveBeenCalledOnce();
    expect(response.headers.get("set-cookie")).toContain("Expires=");
    expect(response.headers.get("set-cookie")).not.toContain("Max-Age");
  });

  it("reports unavailable revocation and still clears the cookie", async () => {
    dependencies.sdk.revokeRequestSession.mockRejectedValue(new Error("database unavailable"));

    const response = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });

    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toContain("Expires=");
    expect(response.headers.get("set-cookie")).not.toContain("Max-Age");
    expect(await response.json()).toEqual({ error: "Session revocation unavailable" });
  });
});
