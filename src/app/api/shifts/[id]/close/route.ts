import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCloseShiftInput } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth();
    const { id } = await context.params;
    const shiftId = Number(id);
    if (!Number.isInteger(shiftId) || shiftId <= 0) {
      throw new AppError("ID shift tidak valid", 400);
    }
    const body = await parseJsonBody(request);
    const input = validateCloseShiftInput(body);
    const shift = await getDb().closeShift(user.storeId, shiftId, input, user);
    return NextResponse.json({ shift });
  } catch (err) {
    return handleApiError(err);
  }
}
