import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireSuperAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function PATCH(request: Request) {
  try {
    verifySameOrigin(request);
    const session = await requireSuperAdmin();
    await enforceMutationRateLimit(
      request,
      session.userId,
      "superadmin-password",
      10,
      15 * 60_000
    );
    const body = await parseJsonBody(request);

    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";

    if (!currentPassword) {
      throw new AppError("Password saat ini wajib diisi", 400);
    }
    if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
      throw new AppError("Password baru harus 4–128 karakter", 400);
    }

    const updated = await getDb().changeOwnPassword(
      session.userId,
      currentPassword,
      newPassword
    );

    await setSessionCookie({
      userId: updated.id,
      storeId: updated.storeId,
      username: updated.username,
      email: updated.email || undefined,
      name: updated.name,
      role: updated.role,
    });

    return NextResponse.json({
      ok: true,
      message: "Password Super Admin berhasil diperbarui",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
