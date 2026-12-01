import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { DEMO_LIMITS, isDemoMode } from "@/lib/demo";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function GET() {
  try {
    await requireAuth();
    const categories = await getDb().listCategories();
    return NextResponse.json({ categories });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const db = getDb();
    if (isDemoMode()) {
      const existing = await db.listCategories();
      if (existing.length >= DEMO_LIMITS.maxCategories) {
        throw new AppError(
          `Mode Demo: maksimal ${DEMO_LIMITS.maxCategories} kategori.`,
          403
        );
      }
    }
    const body = await parseJsonBody(request);
    const name = typeof body.name === "string" ? body.name : "";
    const category = await db.createCategory(name);
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
