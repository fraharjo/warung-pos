import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin, requireAuth } from "@/lib/api-helpers";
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
    const body = await parseJsonBody(request);
    const name = typeof body.name === "string" ? body.name : "";
    const category = await getDb().createCategory(name);
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
