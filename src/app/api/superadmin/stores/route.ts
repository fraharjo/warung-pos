import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireSuperAdmin } from "@/lib/api-helpers";

export async function GET() {
  try {
    await requireSuperAdmin();
    const stores = await getDb().listStores();
    return NextResponse.json({ stores });
  } catch (err) {
    return handleApiError(err);
  }
}
