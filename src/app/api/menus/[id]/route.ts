import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateUpdateMenuInput } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const { id } = await context.params;
    const menuId = Number(id);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu tidak valid", 400);
    }
    const body = await parseJsonBody(request);
    const input = validateUpdateMenuInput(body);
    const menu = await getDb().updateMenu(menuId, input);
    return NextResponse.json({ menu });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const { id } = await context.params;
    const menuId = Number(id);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu tidak valid", 400);
    }
    await getDb().deleteMenu(menuId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
