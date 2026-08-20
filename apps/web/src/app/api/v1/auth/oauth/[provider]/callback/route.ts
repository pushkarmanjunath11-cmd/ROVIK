import { createUserWithProfile, findUserByEmail, usernameAvailable } from "@apexlab/db";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";

import {
  fetchOAuthProfile,
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  validateCallback,
} from "@/lib/auth/oauth";
import { startSession } from "@/lib/auth/session";
import { requestOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/auth/oauth/:provider/callback
 *
 * Finds an existing account by the verified email, or creates one — same
 * `createUserWithProfile` + `startSession` the credentials sign-up uses, so an OAuth
 * account and a password account behave identically everywhere downstream. An email the
 * provider does not report as verified is treated as absent rather than trusted, since a
 * spoofable "email" claim would let one account be silently taken over via another login
 * method.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await params;
  const url = new URL(request.url);
  const origin = requestOrigin(request);

  const jar = await cookies();
  const expectedState = jar.get(OAUTH_STATE_COOKIE)?.value;
  const codeVerifier = jar.get(OAUTH_VERIFIER_COOKIE)?.value;
  jar.delete(OAUTH_STATE_COOKIE);
  jar.delete(OAUTH_VERIFIER_COOKIE);

  const validation = validateCallback({
    provider,
    code: url.searchParams.get("code"),
    state: url.searchParams.get("state"),
    expectedState,
    errorParam: url.searchParams.get("error"),
  });
  if (!validation.ok) {
    return NextResponse.redirect(`${origin}/login?error=${validation.redirectError}`);
  }

  const redirectUri = `${origin}/api/v1/auth/oauth/${validation.provider}/callback`;

  let profile;
  try {
    profile = await fetchOAuthProfile(validation.provider, { code: validation.code, redirectUri, codeVerifier });
  } catch (err) {
    console.error("[apexlab] oauth callback failed", provider, err);
    return NextResponse.redirect(`${origin}/login?error=oauth_failed`);
  }

  if (!profile.email || !profile.emailVerified) {
    return NextResponse.redirect(`${origin}/login?error=oauth_email_unverified`);
  }

  let user = await findUserByEmail(profile.email).catch(() => null);
  let isNewUser = false;
  if (!user) {
    const username = await uniqueUsernameFrom(profile.name || profile.email.split("@")[0]!);
    user = await createUserWithProfile({
      email: profile.email,
      passwordHash: null,
      username,
      displayName: profile.name || username,
    });
    isNewUser = true;
  }

  if (user.status === "suspended") {
    return NextResponse.redirect(`${origin}/login?error=account_suspended`);
  }

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";
  await startSession(user, { userAgent: h.get("user-agent") ?? undefined, ip });

  return NextResponse.redirect(`${origin}${isNewUser ? "/onboarding" : "/dashboard"}`);
}

async function uniqueUsernameFrom(seed: string): Promise<string> {
  const base = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20) || "driver";
  let candidate = base.length >= 3 ? base : `driver_${base}`;
  for (let attempt = 0; !(await usernameAvailable(candidate)); attempt++) {
    if (attempt >= 25) return `driver_${Date.now().toString(36)}`;
    candidate = `${base}${attempt + 2}`;
  }
  return candidate;
}
