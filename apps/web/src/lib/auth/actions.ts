"use server";

import {
  consumeRateLimit,
  createUserWithProfile,
  findUserByEmail,
  isDatabaseConfigured,
  usernameAvailable,
} from "@apexlab/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { dummyVerify, hashPassword, verifyPassword } from "./password";
import { endSession, startSession } from "./session";

export interface FormState {
  error: string | null;
  fieldErrors?: Record<string, string>;
}

const emailSchema = z.string().trim().toLowerCase().email("That does not look like an email address.");
const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters — length beats complexity.")
  .max(200);
const usernameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_]{3,24}$/, "3–24 characters, letters, numbers and underscores only.");

async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    h.get("x-real-ip") ??
    "unknown"
  );
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isDatabaseConfigured()) {
    return { error: "No database is configured, so accounts are unavailable. See /setup." };
  }

  const email = emailSchema.safeParse(formData.get("email"));
  const password = String(formData.get("password") ?? "");
  if (!email.success) return { error: null, fieldErrors: { email: email.error.errors[0]!.message } };
  if (password.length === 0) return { error: null, fieldErrors: { password: "Enter your password." } };

  const ip = await clientIp();
  const allowed = await consumeRateLimit(`auth:login:${ip}`, 10, 0.2).catch(() => true);
  if (!allowed) {
    return { error: "Too many attempts from this address. Wait a minute and try again." };
  }

  const user = await findUserByEmail(email.data);
  if (!user?.password_hash) {
    // Same work either way, so response time does not reveal whether the account exists.
    await dummyVerify();
    return { error: "That email and password combination does not match an account." };
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return { error: "That email and password combination does not match an account." };
  if (user.status === "suspended") {
    return { error: "This account is suspended. Contact support if you think that is wrong." };
  }

  const h = await headers();
  await startSession(user, { userAgent: h.get("user-agent") ?? undefined, ip });
  redirect("/dashboard");
}

export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isDatabaseConfigured()) {
    return { error: "No database is configured, so accounts are unavailable. See /setup." };
  }

  const fieldErrors: Record<string, string> = {};
  const email = emailSchema.safeParse(formData.get("email"));
  const password = passwordSchema.safeParse(formData.get("password"));
  const username = usernameSchema.safeParse(formData.get("username"));
  const displayName = String(formData.get("displayName") ?? "").trim();

  if (!email.success) fieldErrors.email = email.error.errors[0]!.message;
  if (!password.success) fieldErrors.password = password.error.errors[0]!.message;
  if (!username.success) fieldErrors.username = username.error.errors[0]!.message;
  if (displayName.length < 2) fieldErrors.displayName = "Tell us what to call you.";
  if (!email.success || !password.success || !username.success || Object.keys(fieldErrors).length) {
    return { error: null, fieldErrors };
  }

  const ip = await clientIp();
  const allowed = await consumeRateLimit(`auth:signup:${ip}`, 5, 0.05).catch(() => true);
  if (!allowed) return { error: "Too many sign-ups from this address. Try again shortly." };

  if (await findUserByEmail(email.data)) {
    return { error: null, fieldErrors: { email: "An account already exists with this email." } };
  }
  if (!(await usernameAvailable(username.data))) {
    return { error: null, fieldErrors: { username: "That username is taken." } };
  }

  const user = await createUserWithProfile({
    email: email.data,
    passwordHash: await hashPassword(password.data),
    username: username.data,
    displayName,
  });

  const h = await headers();
  await startSession(user, { userAgent: h.get("user-agent") ?? undefined, ip });
  redirect("/onboarding");
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/");
}
