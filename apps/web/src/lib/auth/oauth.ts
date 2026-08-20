import "server-only";

import { createHash, randomBytes } from "node:crypto";

/**
 * OAuth sign-in (Google, Discord). Hand-rolled authorization-code flow, not Auth.js —
 * ARCHITECTURE §2 names Auth.js as the intended stack, but the auth system actually built
 * is a custom opaque-token session store (see session.ts), and adding a second auth
 * library on top of it late, unable to test either against a real provider in this
 * environment, is a worse risk than extending the pattern already proven in production
 * here: HttpOnly state cookie for CSRF, PKCE for Google, a normalised profile shape, and
 * the exact same `startSession`/`createUserWithProfile` calls the credentials flow uses.
 *
 * Apple is deliberately not implemented here. Its client "secret" is a JWT you mint
 * yourself with a private key, team id and key id — none of which this hand-rolled module
 * has anywhere to hold securely, and getting that wrong is a worse failure mode than not
 * offering the button. `isValidProvider` excludes it; the sign-up page already disables an
 * unconfigured provider's button rather than link to a 404, so this degrades the same way.
 */

export type OAuthProviderId = "google" | "discord";

// Next's App Router only allows route files to export recognised handler names (GET,
// POST, dynamic, ...), so these live here rather than in route.ts even though they are
// conceptually route constants.
export const OAUTH_STATE_COOKIE = "apexlab_oauth_state";
export const OAUTH_VERIFIER_COOKIE = "apexlab_oauth_verifier";

export function isValidProvider(id: string): id is OAuthProviderId {
  return id === "google" || id === "discord";
}

interface OAuthProviderConfig {
  id: OAuthProviderId;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  clientId: string | undefined;
  clientSecret: string | undefined;
  usesPkce: boolean;
}

export function getProviderConfig(id: OAuthProviderId): OAuthProviderConfig {
  switch (id) {
    case "google":
      return {
        id,
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        scope: "openid email profile",
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        usesPkce: true,
      };
    case "discord":
      return {
        id,
        authorizeUrl: "https://discord.com/api/oauth2/authorize",
        tokenUrl: "https://discord.com/api/oauth2/token",
        scope: "identify email",
        clientId: process.env.DISCORD_CLIENT_ID,
        clientSecret: process.env.DISCORD_CLIENT_SECRET,
        usesPkce: false,
      };
  }
}

export function isProviderConfigured(id: OAuthProviderId): boolean {
  const c = getProviderConfig(id);
  return !!c.clientId && !!c.clientSecret;
}

export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export interface OAuthProfile {
  providerAccountId: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
}

class OAuthExchangeError extends Error {}

async function exchangeCode(
  provider: OAuthProviderId,
  input: { code: string; redirectUri: string; codeVerifier: string | undefined },
): Promise<string> {
  const config = getProviderConfig(provider);
  if (!config.clientId || !config.clientSecret) throw new OAuthExchangeError("not_configured");

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code: input.code,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
  });
  if (config.usesPkce) {
    if (!input.codeVerifier) throw new OAuthExchangeError("missing_pkce_verifier");
    body.set("code_verifier", input.codeVerifier);
  }

  const res = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
  });
  if (!res.ok) {
    throw new OAuthExchangeError(`token exchange failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new OAuthExchangeError("no access_token in response");
  return data.access_token;
}

async function fetchGoogleProfile(accessToken: string): Promise<OAuthProfile> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new OAuthExchangeError(`userinfo failed: ${res.status}`);
  const data = (await res.json()) as {
    sub: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  return {
    providerAccountId: data.sub,
    email: data.email ?? null,
    emailVerified: !!data.email_verified,
    name: data.name ?? (data.email?.split("@")[0] ?? "Driver"),
  };
}

async function fetchDiscordProfile(accessToken: string): Promise<OAuthProfile> {
  const res = await fetch("https://discord.com/api/users/@me", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new OAuthExchangeError(`userinfo failed: ${res.status}`);
  const data = (await res.json()) as {
    id: string;
    email?: string;
    verified?: boolean;
    username: string;
    global_name?: string | null;
  };
  return {
    providerAccountId: data.id,
    email: data.email ?? null,
    emailVerified: !!data.verified,
    name: data.global_name ?? data.username,
  };
}

export async function fetchOAuthProfile(
  provider: OAuthProviderId,
  input: { code: string; redirectUri: string; codeVerifier: string | undefined },
): Promise<OAuthProfile> {
  const accessToken = await exchangeCode(provider, input);
  return provider === "google" ? fetchGoogleProfile(accessToken) : fetchDiscordProfile(accessToken);
}

export { OAuthExchangeError };

/**
 * Every reason the callback route can refuse to proceed, decided as pure logic so it is
 * testable without a real Next.js request scope (`next/headers`'s `cookies()`/`headers()`
 * throw outside one — there is no way to unit test a route handler that calls them
 * directly). The route itself does only I/O: read the cookie jar and the query string,
 * call this, act on the result.
 *
 * `expectedState` coming back `undefined` (cookie absent — expired, cleared, or a replayed
 * callback) is rejected the same as a mismatch, not treated as "no check to make".
 */
export type CallbackValidation =
  | { ok: true; provider: OAuthProviderId; code: string }
  | { ok: false; redirectError: string };

export function validateCallback(input: {
  provider: string;
  code: string | null;
  state: string | null;
  expectedState: string | undefined;
  errorParam: string | null;
}): CallbackValidation {
  if (!isValidProvider(input.provider)) {
    return { ok: false, redirectError: "oauth_unknown_provider" };
  }
  if (!isProviderConfigured(input.provider)) {
    return { ok: false, redirectError: "oauth_not_configured" };
  }
  if (input.errorParam) {
    return { ok: false, redirectError: "oauth_denied" };
  }
  if (!input.code || !input.state || !input.expectedState || input.state !== input.expectedState) {
    return { ok: false, redirectError: "oauth_state_mismatch" };
  }
  return { ok: true, provider: input.provider, code: input.code };
}
