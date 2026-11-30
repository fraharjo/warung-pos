import { NextResponse } from "next/server";
import { getDb, getDbMode } from "@/lib/db";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateUpdateSettingsInput } from "@/lib/validation";

export async function GET() {
  try {
    await requireAuth();
    const settings = await getDb().getSettings();
    return NextResponse.json({ settings, dbMode: getDbMode() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const body = await parseJsonBody(request);
    const input = validateUpdateSettingsInput(body);
    const settings = await getDb().updateSettings(input);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}
