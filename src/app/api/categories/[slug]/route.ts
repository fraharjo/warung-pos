import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    const { slug } = await context.params;
    await getDb().deleteCategory(admin.storeId, decodeURIComponent(slug));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
