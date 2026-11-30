import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCreateMenuInput } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const includeInactive =
      searchParams.get("includeInactive") === "true" && user.role === "admin";
    const menus = await getDb().listMenus(includeInactive);
    return NextResponse.json({ menus });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    const body = await parseJsonBody(request);
    const input = validateCreateMenuInput(body);
    const menu = await getDb().createMenu(input, admin);
    return NextResponse.json({ menu }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
