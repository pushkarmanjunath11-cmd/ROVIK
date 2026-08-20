import { consumeRateLimit } from "@apexlab/db";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";

import {
  generatePkce,
  getProviderConfig,
  isProviderConfigured,
  isValidProvider,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
} from "@/lib/auth/oauth";
import { requestOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/auth/oauth/:provider
 *
 * Starts the flow: a random `state` goes into an HttpOnly cookie and into the authorize
 * URL, so the callback can reject anything that didn't originate from this browser
 * (the standard OAuth CSRF defence). Google additionally gets a PKCE challenge, since
 * Google requires it for this client type; Discord does not.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await params;
  const origin = requestOrigin(request);

  if (!isValidProvider(provider)) {
    return NextResponse.redirect(`${origin}/login?error=oauth_unknown_provider`);
  }
  if (!isProviderConfigured(provider)) {
    return NextResponse.json(
      { error: "not_configured", message: `${provider} sign-in is not configured on this deployment.` },
      { status: 503 },
    );
  }

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";
  const allowed = await consumeRateLimit(`auth:oauth:${provider}:${ip}`, 15, 0.2).catch(() => true);
  if (!allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const config = getProviderConfig(provider);
  const state = randomBytes(24).toString("base64url");
  const redirectUri = `${origin}/api/v1/auth/oauth/${provider}/callback`;

  const authUrl = new URL(config.authorizeUrl);
  authUrl.searchParams.set("client_id", config.clientId!);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", config.scope);
  authUrl.searchParams.set("state", state);

  const jar = await cookies();
  const cookieOpts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 600,
  };
  jar.set(OAUTH_STATE_COOKIE, state, cookieOpts);

  if (config.usesPkce) {
    const { verifier, challenge } = generatePkce();
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    jar.set(OAUTH_VERIFIER_COOKIE, verifier, cookieOpts);
  }

  return NextResponse.redirect(authUrl.toString());
}
