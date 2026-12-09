import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { DEMO_LIMITS, isDemoMode } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateUpdateMenuInput } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "menus", 60, 60_000);
    const { id } = await context.params;
    const menuId = Number(id);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu tidak valid", 400);
    }
    const body = await parseJsonBody(request);
    const input = validateUpdateMenuInput(body);
    const db = getDb();
    if (
      isDemoMode(admin.storeId) &&
      (input.isArchived === true || input.isActive === false)
    ) {
      const activeMenus = await db.listMenus(admin.storeId, false);
      if (
        activeMenus.length <= DEMO_LIMITS.minMenus &&
        activeMenus.some((m) => m.id === menuId)
      ) {
        throw new AppError(
          `Mode Demo: minimal harus tersisa ${DEMO_LIMITS.minMenus} menu aktif.`,
          403
        );
      }
    }
    const menu = await db.updateMenu(admin.storeId, menuId, input);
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
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "menus", 60, 60_000);
    const { id } = await context.params;
    const menuId = Number(id);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu tidak valid", 400);
    }
    const db = getDb();
    if (isDemoMode(admin.storeId)) {
      const activeMenus = await db.listMenus(admin.storeId, false);
      if (activeMenus.length <= DEMO_LIMITS.minMenus) {
        throw new AppError(
          `Mode Demo: minimal harus tersisa ${DEMO_LIMITS.minMenus} menu aktif.`,
          403
        );
      }
    }
    await db.deleteMenu(admin.storeId, menuId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
