import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validatePlatforms } from "@/lib/validation";

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "settings", 30, 60_000);
    const body = await parseJsonBody(request);
    const platforms = validatePlatforms(body.platforms);
    const settings = await getDb().updateSettings(admin.storeId, { platforms });
    return NextResponse.json({ platforms: settings.platforms, settings });
  } catch (err) {
    return handleApiError(err);
  }
}
