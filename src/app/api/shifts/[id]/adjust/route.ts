import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateShiftAdjustmentInput } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "shifts", 30, 60_000);
    const { id } = await context.params;
    const shiftId = Number(id);
    if (!Number.isInteger(shiftId) || shiftId <= 0) {
      throw new AppError("ID shift tidak valid", 400);
    }
    const body = await parseJsonBody(request);
    const input = validateShiftAdjustmentInput(body);
    const adjustment = await getDb().addShiftAdjustment(admin.storeId, shiftId, input, admin);
    return NextResponse.json({ adjustment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
