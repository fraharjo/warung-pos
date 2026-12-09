import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { isDemoMode } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateFeatureFlagsInput } from "@/lib/validation";

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "settings", 30, 60_000);

    if (isDemoMode(admin.storeId)) {
      throw new AppError(
        "Mode Demo: pengaturan fitur aplikasi dikunci agar semua fitur tetap bisa dicoba pengunjung.",
        403
      );
    }

    const body = await parseJsonBody(request);
    const flags = validateFeatureFlagsInput(body);
    const settings = await getDb().updateSettings(admin.storeId, flags);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}
