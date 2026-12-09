import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireSuperAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const session = await requireSuperAdmin();
    await enforceMutationRateLimit(
      request,
      session.userId,
      "superadmin-reset-owner-pw",
      10,
      15 * 60_000
    );
    const { id } = await context.params;
    const storeId = Number(id);
    if (!Number.isInteger(storeId) || storeId <= 0) {
      throw new AppError("ID warung tidak valid", 400);
    }

    const body = await parseJsonBody(request);
    const password = typeof body.password === "string" ? body.password : "";
    if (!password || password.length < 4 || password.length > 128) {
      throw new AppError("Password baru harus 4–128 karakter", 400);
    }

    const owner = await getDb().resetStoreOwnerPassword(storeId, password);
    return NextResponse.json({
      ok: true,
      owner: { id: owner.id, username: owner.username, name: owner.name },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
