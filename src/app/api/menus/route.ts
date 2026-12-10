import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { DEMO_LIMITS, isDemoMode } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCreateMenuInput } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const isAdminLike = user.role === "admin" || user.role === "superadmin";
    const { searchParams } = new URL(request.url);
    const includeInactive =
      searchParams.get("includeInactive") === "true" && isAdminLike;
    const includeArchived =
      searchParams.get("includeArchived") === "true" && isAdminLike;
    const menus = await getDb().listMenus(
      user.storeId,
      includeInactive,
      includeArchived
    );
    const safeMenus = isAdminLike
      ? menus
      : menus.map((m) => ({
          ...m,
          costPrice: undefined,
          variants: m.variants?.map((v) => ({ name: v.name, price: v.price })),
        }));
    return NextResponse.json({ menus: safeMenus });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "menus", 60, 60_000);
    const db = getDb();
    if (isDemoMode(admin.storeId)) {
      const existing = await db.listMenus(admin.storeId, true);
      if (existing.length >= DEMO_LIMITS.maxMenus) {
        throw new AppError(
          `Mode Demo: maksimal ${DEMO_LIMITS.maxMenus} menu.`,
          403
        );
      }
    }
    const body = await parseJsonBody(request);
    const input = validateCreateMenuInput(body);
    const menu = await db.createMenu(admin.storeId, input, admin);
    return NextResponse.json({ menu }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
