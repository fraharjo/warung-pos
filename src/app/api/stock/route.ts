import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import {
  clampLimit,
  parseJsonBody,
  validateAdjustStockInput,
  validateSetOpeningStockItems,
} from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const admin = await requireAdmin();
    const { searchParams } = new URL(request.url);
    const limit = clampLimit(searchParams.get("limit"), 50, 10, 200);
    const db = getDb();
    const [menus, logs] = await Promise.all([
      db.listMenus(admin.storeId, true),
      db.listStockLogs(admin.storeId, limit),
    ]);
    return NextResponse.json({
      stockMenus: menus.filter((m) => m.trackStock),
      logs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "stock", 60, 60_000);
    const body = await parseJsonBody(request);

    const db = getDb();
    if (body.action === "set_opening") {
      const items = validateSetOpeningStockItems(body.items);
      const updated = await db.setDailyOpeningStock(admin.storeId, items, admin);
      return NextResponse.json({ menus: updated });
    }

    if ("items" in body && Array.isArray(body.items)) {
      if (body.items.length === 0 || body.items.length > 200) {
        throw new AppError("Jumlah item stok tidak valid", 400);
      }
      const items = body.items.map(validateAdjustStockInput);
      const updated = await db.adjustStockBatch(admin.storeId, items, admin);
      return NextResponse.json({ menus: updated });
    }

    const input = validateAdjustStockInput(body);
    const updated = await db.adjustStock(admin.storeId, input, admin);
    return NextResponse.json({ menu: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
