import { NextResponse } from "next/server";
import { getDb, getDbMode } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { isDemoMode } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateUpdateSettingsInput } from "@/lib/validation";

export async function GET() {
  try {
    const session = await requireAuth();
    const settings = await getDb().getSettings(session.storeId);
    return NextResponse.json({ settings, dbMode: getDbMode() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "settings", 30, 60_000);
    if (isDemoMode(admin.storeId)) {
      throw new AppError(
        "Mode Demo: pengaturan toko & logo dikunci agar tampilan demo tetap rapi.",
        403
      );
    }
    const body = await parseJsonBody(request);
    const input = validateUpdateSettingsInput(body);
    const settings = await getDb().updateSettings(admin.storeId, input);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}
