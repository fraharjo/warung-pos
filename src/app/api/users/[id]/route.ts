import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { isDemoMode, isProtectedDemoUsername } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateUpdateUserInput } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "users", 30, 60_000);
    const { id } = await context.params;
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new AppError("ID pengguna tidak valid", 400);
    }

    const db = getDb();
    if (isDemoMode(admin.storeId)) {
      const target = await db.findUserById(userId);
      if (target && isProtectedDemoUsername(target.username)) {
        throw new AppError(
          "Mode Demo: akun demo (admin/kasir) tidak dapat diubah agar tetap bisa dipakai pengunjung lain.",
          403
        );
      }
    }

    const body = await parseJsonBody(request);
    const input = validateUpdateUserInput(body);
    const user = await db.updateUser(admin.storeId, userId, input, admin.userId);
    if (userId === admin.userId && user.isActive !== false) {
      await setSessionCookie({
        userId: user.id,
        storeId: user.storeId,
        username: user.username,
        email: user.email || undefined,
        name: user.name,
        role: user.role,
      });
    }
    return NextResponse.json({ user });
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
    await enforceMutationRateLimit(request, admin.userId, "users", 30, 60_000);
    const { id } = await context.params;
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new AppError("ID pengguna tidak valid", 400);
    }

    const db = getDb();
    if (isDemoMode(admin.storeId)) {
      const target = await db.findUserById(userId);
      if (target && isProtectedDemoUsername(target.username)) {
        throw new AppError(
          "Mode Demo: akun demo (admin/kasir) tidak dapat dihapus.",
          403
        );
      }
    }

    await db.deleteUser(admin.storeId, userId, admin.userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
