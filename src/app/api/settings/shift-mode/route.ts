import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const body = await parseJsonBody(request);
    const blindShiftClose = Boolean(body.blindShiftClose);
    const settings = await getDb().updateSettings({ blindShiftClose });
    return NextResponse.json({
      blindShiftClose: settings.blindShiftClose,
      settings,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
