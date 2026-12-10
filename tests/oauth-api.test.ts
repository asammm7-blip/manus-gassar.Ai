import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("@/constants/oauth", () => ({ getApiBaseUrl: () => "https://api.example.test" }));
vi.mock("@/lib/_core/auth", () => ({ getSessionToken: async () => null }));
vi.mock("@/lib/_core/logger", () => ({ logger: { error: vi.fn() } }));

import { exchangeOAuthCode } from "@/lib/_core/api";

const fetchMock = vi.fn();

describe("mobile OAuth code exchange", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ app_session_id: "session-fixture", user: { openId: "user-fixture" } }),
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("sends code and state in a POST body, not the URL", async () => {
    const result = await exchangeOAuthCode("code-fixture", "state-fixture");

    expect(result.sessionToken).toBe("session-fixture");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.test/api/oauth/mobile");
    expect(url).not.toContain("code-fixture");
    expect(url).not.toContain("state-fixture");
    expect(request.method).toBe("POST");
    expect(request.body).toBe(JSON.stringify({ code: "code-fixture", state: "state-fixture" }));
  });
});
