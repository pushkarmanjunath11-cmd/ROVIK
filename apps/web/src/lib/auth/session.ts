import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  createSession,
  deleteSession,
  findSessionUser,
  getProfile,
  isDatabaseConfigured,
  loadEntitlements,
  type Entitlements,
  type ProfileRow,
  type UserRow,
} from "@apexlab/db";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "apexlab_session";
const SESSION_TTL_DAYS = 30;

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Timing-safe compare for opaque tokens (pairing codes, share slugs). */
export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export interface SessionUser {
  id: string;
  email: string;
  role: "user" | "moderator" | "admin";
  profile: ProfileRow | null;
  entitlements: Entitlements | null;
}

/**
 * Reads the session cookie and resolves the user.
 *
 * Returns null — never throws — when no database is configured, so every page can render
 * its signed-out or demo state instead of erroring on a fresh clone.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  if (!isDatabaseConfigured()) return null;
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  try {
    const user = await findSessionUser(hashToken(token));
    if (!user) return null;
    const [profile, entitlements] = await Promise.all([
      getProfile(user.id),
      loadEntitlements(user.id),
    ]);
    return { id: user.id, email: user.email, role: user.role, profile, entitlements };
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

export async function startSession(user: UserRow, meta: { userAgent?: string; ip?: string }): Promise<void> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  await createSession({
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt,
    userAgent: meta.userAgent ?? null,
    ip: meta.ip ?? null,
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && isDatabaseConfigured()) {
    await deleteSession(hashToken(token)).catch(() => {});
  }
  jar.delete(SESSION_COOKIE);
}

/* --------------------------------------------------------- entitlements -- */

/**
 * Feature gates read entitlement keys, never plan names — so a plan can be renamed,
 * repriced or replaced from the admin dashboard without touching code.
 */
export function can(user: SessionUser | null, key: string): boolean {
  const v = user?.entitlements?.values[key];
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  return false;
}

export function limitOf(user: SessionUser | null, key: string, fallback: number): number {
  const v = user?.entitlements?.values[key];
  return typeof v === "number" ? v : fallback;
}

/** -1 means unlimited throughout the entitlement system. */
export function isUnlimited(value: number): boolean {
  return value === -1;
}
