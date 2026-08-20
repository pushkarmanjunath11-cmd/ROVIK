import { revokeDevice } from "@apexlab/db";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/devices/:id/revoke
 *
 * Revokes the device and every token issued to it, in one transaction. The bridge's next
 * frame is rejected — revocation is immediate, not eventual.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const { id } = await params;
  await revokeDevice(user.id, id);
  return NextResponse.redirect(new URL("/settings/devices", request.url), { status: 303 });
}
