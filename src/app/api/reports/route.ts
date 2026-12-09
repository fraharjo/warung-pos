import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getTodayWIB } from "@/lib/format";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { validateDateParam } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const admin = await requireAdmin();
    const { searchParams } = new URL(request.url);
    const today = getTodayWIB();
    const dateFrom = validateDateParam(searchParams.get("dateFrom"), today);
    const dateTo = validateDateParam(searchParams.get("dateTo"), today);

    const report = await getDb().getSalesReport(admin.storeId, dateFrom, dateTo);
    return NextResponse.json({ report });
  } catch (err) {
    return handleApiError(err);
  }
}
