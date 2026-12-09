import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateQuickNotes } from "@/lib/validation";

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    const session = await requireAuth();
    await enforceMutationRateLimit(request, session.userId, "settings", 30, 60_000);
    const body = await parseJsonBody(request);
    const quickNotes = validateQuickNotes(body.quickNotes);
    const settings = await getDb().updateSettings(session.storeId, { quickNotes });
    return NextResponse.json({ quickNotes: settings.quickNotes, settings });
  } catch (err) {
    return handleApiError(err);
  }
}
