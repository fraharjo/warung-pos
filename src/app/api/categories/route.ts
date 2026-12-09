import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
import { DEMO_LIMITS, isDemoMode } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

export async function GET() {
  try {
    const session = await requireAuth();
    const categories = await getDb().listCategories(session.storeId);
    return NextResponse.json({ categories });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "categories", 60, 60_000);
    const db = getDb();
    if (isDemoMode(admin.storeId)) {
      const existing = await db.listCategories(admin.storeId);
      if (existing.length >= DEMO_LIMITS.maxCategories) {
        throw new AppError(
          `Mode Demo: maksimal ${DEMO_LIMITS.maxCategories} kategori.`,
          403
        );
      }
    }
    const body = await parseJsonBody(request);
    const name = typeof body.name === "string" ? body.name : "";
    const category = await db.createCategory(admin.storeId, name);
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
