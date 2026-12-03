import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validatePlatforms } from "@/lib/validation";

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const body = await parseJsonBody(request);
    const platforms = validatePlatforms(body.platforms);
    const settings = await getDb().updateSettings({ platforms });
    return NextResponse.json({ platforms: settings.platforms, settings });
  } catch (err) {
    return handleApiError(err);
  }
}
