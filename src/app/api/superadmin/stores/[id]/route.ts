import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireSuperAdmin } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    await requireSuperAdmin();
    const { id } = await context.params;
    const storeId = Number(id);
    if (!Number.isInteger(storeId) || storeId <= 0) {
      throw new AppError("ID warung tidak valid", 400);
    }

    const body = await parseJsonBody(request);
    const input: { isActive?: boolean; name?: string } = {};
    if (body.isActive !== undefined) {
      input.isActive = Boolean(body.isActive);
    }
    if (body.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        body.name.trim().length < 2 ||
        body.name.trim().length > 80
      ) {
        throw new AppError("Nama warung harus 2–80 karakter", 400);
      }
      input.name = body.name.trim();
    }

    const store = await getDb().updateStore(storeId, input);
    return NextResponse.json({ store });
  } catch (err) {
    return handleApiError(err);
  }
}
