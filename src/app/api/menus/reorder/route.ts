import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "menus", 60, 60_000);
    const body = await parseJsonBody(request);
    if (!Array.isArray(body.orderedIds) || body.orderedIds.length > 500) {
      throw new AppError("Daftar urutan menu tidak valid", 400);
    }
    const orderedIds = body.orderedIds.map((id) => Number(id));
    if (orderedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new AppError("ID menu pada urutan tidak valid", 400);
    }
    await getDb().reorderMenus(admin.storeId, orderedIds);
    const menus = await getDb().listMenus(admin.storeId, true);
    return NextResponse.json({ menus });
  } catch (err) {
    return handleApiError(err);
  }
}
