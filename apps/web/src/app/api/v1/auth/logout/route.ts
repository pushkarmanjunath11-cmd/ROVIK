import { NextResponse } from "next/server";

import { endSession } from "@/lib/auth/session";

export async function POST(request: Request): Promise<NextResponse> {
  await endSession();
  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
