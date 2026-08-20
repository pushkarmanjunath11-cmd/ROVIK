import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchOAuthProfile,
  generatePkce,
  isProviderConfigured,
  isValidProvider,
  validateCallback,
} from "./oauth";

describe("isValidProvider", () => {
  it("accepts google and discord", () => {
    expect(isValidProvider("google")).toBe(true);
    expect(isValidProvider("discord")).toBe(true);
  });

  it("rejects apple — deliberately not implemented, see the module docstring", () => {
    expect(isValidProvider("apple")).toBe(false);
  });

  it("rejects anything else", () => {
    expect(isValidProvider("github")).toBe(false);
    expect(isValidProvider("")).toBe(false);
  });
});

describe("isProviderConfigured", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is false with neither id nor secret set", () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect(isProviderConfigured("google")).toBe(false);
  });

  it("is false with only the client id set", () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect(isProviderConfigured("google")).toBe(false);
  });

  it("is true once both id and secret are set", () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "secret");
    expect(isProviderConfigured("discord")).toBe(true);
  });
});

describe("generatePkce", () => {
  it("produces a challenge that is the SHA-256 of the verifier, base64url-encoded", () => {
    const { verifier, challenge } = generatePkce();
    const expected = createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe(expected);
  });

  it("never repeats a verifier across calls", () => {
    const a = generatePkce();
    const b = generatePkce();
    expect(a.verifier).not.toBe(b.verifier);
  });
});

describe("validateCallback", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  const valid = { provider: "google", code: "abc", state: "s1", expectedState: "s1", errorParam: null };

  it("accepts a request whose state matches the cookie", () => {
    const result = validateCallback(valid);
    expect(result).toEqual({ ok: true, provider: "google", code: "abc" });
  });

  it("rejects an unknown provider", () => {
    const result = validateCallback({ ...valid, provider: "github" });
    expect(result).toEqual({ ok: false, redirectError: "oauth_unknown_provider" });
  });

  it("rejects a provider with no client secret configured", () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    const result = validateCallback(valid);
    expect(result).toEqual({ ok: false, redirectError: "oauth_not_configured" });
  });

  it("rejects when the provider reports an error (user denied consent)", () => {
    const result = validateCallback({ ...valid, errorParam: "access_denied" });
    expect(result).toEqual({ ok: false, redirectError: "oauth_denied" });
  });

  it("rejects a missing code", () => {
    const result = validateCallback({ ...valid, code: null });
    expect(result).toEqual({ ok: false, redirectError: "oauth_state_mismatch" });
  });

  it("rejects a missing state param", () => {
    const result = validateCallback({ ...valid, state: null });
    expect(result).toEqual({ ok: false, redirectError: "oauth_state_mismatch" });
  });

  it("rejects when the state cookie is absent — expired, cleared, or a replay", () => {
    const result = validateCallback({ ...valid, expectedState: undefined });
    expect(result).toEqual({ ok: false, redirectError: "oauth_state_mismatch" });
  });

  it("rejects a state that does not match the cookie — the actual CSRF defence", () => {
    const result = validateCallback({ ...valid, state: "attacker-supplied" });
    expect(result).toEqual({ ok: false, redirectError: "oauth_state_mismatch" });
  });
});

describe("fetchOAuthProfile", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("exchanges the code and normalises Google's userinfo response", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("oauth2.googleapis.com/token")) {
        const body = new URLSearchParams(init!.body as string);
        expect(body.get("code_verifier")).toBe("verifier123");
        expect(body.get("code")).toBe("auth_code");
        return new Response(JSON.stringify({ access_token: "at_1" }), { status: 200 });
      }
      if (url.includes("googleapis.com/oauth2/v3/userinfo")) {
        expect(init!.headers as Record<string, string>).toMatchObject({ authorization: "Bearer at_1" });
        return new Response(
          JSON.stringify({ sub: "g_1", email: "driver@example.com", email_verified: true, name: "Driver" }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const profile = await fetchOAuthProfile("google", {
      code: "auth_code",
      redirectUri: "https://app.example/callback",
      codeVerifier: "verifier123",
    });

    expect(profile).toEqual({
      providerAccountId: "g_1",
      email: "driver@example.com",
      emailVerified: true,
      name: "Driver",
    });
  });

  it("rejects a Google exchange with no PKCE verifier", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
    vi.stubGlobal("fetch", vi.fn());

    await expect(
      fetchOAuthProfile("google", { code: "c", redirectUri: "https://app.example/callback", codeVerifier: undefined }),
    ).rejects.toThrow(/pkce/i);
  });

  it("normalises Discord's userinfo response and does not send a code_verifier", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "secret");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("discord.com/api/oauth2/token")) {
        const body = new URLSearchParams(init!.body as string);
        expect(body.has("code_verifier")).toBe(false);
        return new Response(JSON.stringify({ access_token: "at_2" }), { status: 200 });
      }
      if (url.includes("discord.com/api/users/@me")) {
        return new Response(
          JSON.stringify({ id: "d_1", email: "driver@example.com", verified: true, username: "driver", global_name: "Driver Name" }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const profile = await fetchOAuthProfile("discord", {
      code: "auth_code",
      redirectUri: "https://app.example/callback",
      codeVerifier: undefined,
    });

    expect(profile).toEqual({
      providerAccountId: "d_1",
      email: "driver@example.com",
      emailVerified: true,
      name: "Driver Name",
    });
  });

  it("throws when the token endpoint rejects the code", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "secret");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("invalid_grant", { status: 400 })),
    );

    await expect(
      fetchOAuthProfile("discord", { code: "bad", redirectUri: "https://app.example/callback", codeVerifier: undefined }),
    ).rejects.toThrow(/token exchange failed/i);
  });

  it("throws when the token response has no access_token", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "secret");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );

    await expect(
      fetchOAuthProfile("discord", { code: "c", redirectUri: "https://app.example/callback", codeVerifier: undefined }),
    ).rejects.toThrow(/access_token/i);
  });
});
