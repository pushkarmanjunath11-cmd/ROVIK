"use server";

import {
  createLeague,
  createLeagueRound,
  isDatabaseConfigured,
  joinLeagueByInviteCode,
  leagueBySlug,
  listLeagueRounds,
} from "@apexlab/db";
import { MAPPED_TRACK_IDS } from "@apexlab/telemetry-core";
import { revalidatePath } from "next/cache";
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

const trackSchema = z.enum(MAPPED_TRACK_IDS as [string, ...string[]]);

export async function createRoundAction(
  _prev: LeagueFormState,
  formData: FormData,
): Promise<LeagueFormState> {
  const user = await requireUser();
  if (!isDatabaseConfigured()) return { error: "No database is configured. See /setup." };

  const slug = String(formData.get("slug") ?? "");
  const league = await leagueBySlug(slug).catch(() => null);
  if (!league) return { error: "That league no longer exists." };
  // Never trust a client-supplied league id for a privileged write — re-derive the league
  // from its slug and check ownership server-side.
  if (league.owner_id !== user.id) {
    return { error: "Only the league owner can schedule rounds." };
  }

  const track = trackSchema.safeParse(formData.get("trackId"));
  if (!track.success) {
    return { error: null, fieldErrors: { trackId: "Choose a circuit with a corner map." } };
  }

  const existing = await listLeagueRounds(league.id).catch(() => []);
  const nextOrdinal = existing.reduce((max, r) => Math.max(max, r.ordinal), 0) + 1;

  await createLeagueRound({
    leagueId: league.id,
    ordinal: nextOrdinal,
    trackId: track.data,
    scheduledAt: null,
  }).catch(() => null);

  revalidatePath(`/leagues/${slug}`);
  return { error: null };
}
