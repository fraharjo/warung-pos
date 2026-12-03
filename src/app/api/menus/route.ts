import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { DEMO_LIMITS, isDemoMode } from "@/lib/demo";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCreateMenuInput } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const includeInactive =
      searchParams.get("includeInactive") === "true" && user.role === "admin";
    const includeArchived =
      searchParams.get("includeArchived") === "true" && user.role === "admin";
    const menus = await getDb().listMenus(includeInactive, includeArchived);
    return NextResponse.json({ menus });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    const db = getDb();
    if (isDemoMode()) {
      const existing = await db.listMenus(true);
      if (existing.length >= DEMO_LIMITS.maxMenus) {
        throw new AppError(
          `Mode Demo: maksimal ${DEMO_LIMITS.maxMenus} menu.`,
          403
        );
      }
    }
    const body = await parseJsonBody(request);
    const input = validateCreateMenuInput(body);
    const menu = await db.createMenu(input, admin);
    return NextResponse.json({ menu }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
