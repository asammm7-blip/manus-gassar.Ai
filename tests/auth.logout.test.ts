import { beforeEach, describe, expect, it, vi } from "vitest";

const dependencies = vi.hoisted(() => ({
  revokeRequestSession: vi.fn(),
}));

vi.mock("../server/_core/sdk", () => ({ sdk: dependencies }));

import { appRouter } from "../server/routers";
import { COOKIE_NAME } from "../shared/const";
import { getSessionCookieOptions } from "../server/_core/cookies";
import type { TrpcContext } from "../server/_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(): { ctx: TrpcContext; clearedCookies: CookieCall[] } {
  const clearedCookies: CookieCall[] = [];
  
  const user: AuthenticatedUser = {
    id: 1,
    openId: "sample-user",
    email: "sample@example.com",
    name: "Sample User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };
  
  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
    } as TrpcContext["res"],
  };
  
  return { ctx, clearedCookies };
}

describe("auth.logout", () => {
  beforeEach(() => {
    dependencies.revokeRequestSession.mockReset().mockResolvedValue(undefined);
  });

  it("clears the session cookie and reports success", async () => {
    const { ctx, clearedCookies } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(dependencies.revokeRequestSession).toHaveBeenCalledWith(ctx.req);
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    expect(clearedCookies[0]?.options).toMatchObject({
      secure: true,
      sameSite: "none",
      httpOnly: true,
      path: "/",
    });
    expect(clearedCookies[0]?.options).not.toHaveProperty("maxAge");
  });

  it("clears the cookie even when durable revocation fails", async () => {
    dependencies.revokeRequestSession.mockRejectedValue(new Error("database unavailable"));
    const { ctx, clearedCookies } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    await expect(caller.auth.logout()).rejects.toThrow("database unavailable");
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
  });

  it("shares cookies only with an approved Manus parent domain", () => {
    const trusted = getSessionCookieOptions({
      hostname: "3000-preview.manus.computer",
      protocol: "https",
      headers: {},
    } as TrpcContext["req"]);
    const untrusted = getSessionCookieOptions({
      hostname: "api.example.com",
      protocol: "https",
      headers: {},
    } as TrpcContext["req"]);

    expect(trusted.domain).toBe(".manus.computer");
    expect(untrusted.domain).toBeUndefined();
  });
});
