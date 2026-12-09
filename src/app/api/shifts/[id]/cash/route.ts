import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCashMovementInput } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth();
    await enforceMutationRateLimit(request, user.userId, "shifts", 60, 60_000);
    const { id } = await context.params;
    const shiftId = Number(id);
    if (!Number.isInteger(shiftId) || shiftId <= 0) {
      throw new AppError("ID shift tidak valid", 400);
    }
    const body = await parseJsonBody(request);
    const input = validateCashMovementInput(body);
    const db = getDb();
    const movement = await db.addCashMovement(user.storeId, shiftId, input, user);
    const activeShift = await db.getActiveShift(user.storeId);
    return NextResponse.json({ movement, shift: activeShift }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
