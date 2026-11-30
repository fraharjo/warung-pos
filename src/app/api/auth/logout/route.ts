import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
