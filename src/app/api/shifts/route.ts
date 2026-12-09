import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import {
  clampLimit,
  parseJsonBody,
  validateOpenShiftInput,
} from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const includeHistory =
      searchParams.get("includeHistory") === "true" &&
      (user.role === "admin" || user.role === "superadmin");
    const limit = clampLimit(searchParams.get("limit"), 30, 1, 100);
    const db = getDb();

    const [activeShift, lastClosedShift, shifts] = await Promise.all([
      db.getActiveShift(user.storeId),
      db.getLastClosedShift(user.storeId),
      includeHistory
        ? db.listShifts(user.storeId, limit)
        : Promise.resolve(undefined),
    ]);

    return NextResponse.json({
      activeShift,
      lastClosedShift,
      ...(shifts !== undefined ? { shifts } : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth();
    await enforceMutationRateLimit(request, user.userId, "shifts", 30, 60_000);
    const body = await parseJsonBody(request);
    const input = validateOpenShiftInput(body);
    const shift = await getDb().openShift(user.storeId, input, user);
    return NextResponse.json({ shift }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
