"use server";

import { createLeague, isDatabaseConfigured, joinLeagueByInviteCode, leagueBySlug } from "@apexlab/db";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";

export interface LeagueFormState {
  error: string | null;
  fieldErrors?: Record<string, string>;
}

const nameSchema = z.string().trim().min(3, "At least 3 characters.").max(60);

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return base.length >= 3 ? base : `league-${base}`;
}

export async function createLeagueAction(
  _prev: LeagueFormState,
  formData: FormData,
): Promise<LeagueFormState> {
  const user = await requireUser();
  if (!isDatabaseConfigured()) return { error: "No database is configured. See /setup." };

  const name = nameSchema.safeParse(formData.get("name"));
  if (!name.success) return { error: null, fieldErrors: { name: name.error.errors[0]!.message } };
  const description = String(formData.get("description") ?? "").trim() || null;
  const isPublic = formData.get("isPublic") === "on";

  let slug = slugify(name.data);
  for (let attempt = 0; (await leagueBySlug(slug)) !== null; attempt++) {
    if (attempt >= 20) {
      return {
        error: null,
        fieldErrors: { name: "Could not find an available URL for that name — try something more distinctive." },
      };
    }
    slug = `${slugify(name.data)}-${attempt + 2}`;
  }

  const league = await createLeague({
    ownerId: user.id,
    name: name.data,
    slug,
    description,
    gameId: "f1-25",
    isPublic,
  }).catch(() => null);

  if (!league) return { error: "Could not create the league. Try again." };
  redirect(`/leagues/${league.slug}`);
}

const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6,10}$/, "That doesn't look like an invite code.");

export async function joinLeagueAction(
  _prev: LeagueFormState,
  formData: FormData,
): Promise<LeagueFormState> {
  const user = await requireUser();
  if (!isDatabaseConfigured()) return { error: "No database is configured. See /setup." };

  const code = codeSchema.safeParse(formData.get("inviteCode"));
  if (!code.success) return { error: null, fieldErrors: { inviteCode: code.error.errors[0]!.message } };

  const league = await joinLeagueByInviteCode({ userId: user.id, inviteCode: code.data }).catch(
    () => null,
  );
  if (!league) {
    return {
      error: null,
      fieldErrors: { inviteCode: "That code is not valid, or the league is full." },
    };
  }
  redirect(`/leagues/${league.slug}`);
}
