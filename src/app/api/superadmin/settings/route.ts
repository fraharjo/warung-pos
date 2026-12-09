import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireSuperAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function GET() {
  try {
    await requireSuperAdmin();
    const platformSettings = await getDb().getPlatformSettings();
    return NextResponse.json({ platformSettings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    const session = await requireSuperAdmin();
    await enforceMutationRateLimit(request, session.userId, "superadmin-settings", 30, 60_000);
    const body = await parseJsonBody(request);
    const supportWa =
      typeof body.supportWa === "string" ? body.supportWa.trim() : "";
    if (supportWa.length > 40) {
      throw new AppError("Nomor WhatsApp CS maksimal 40 karakter", 400);
    }
    const platformSettings = await getDb().updatePlatformSettings({
      supportWa,
    });
    return NextResponse.json({ platformSettings });
  } catch (err) {
    return handleApiError(err);
  }
}
