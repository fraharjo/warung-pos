import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getTodayWIB } from "@/lib/format";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import {
  clampLimit,
  parseJsonBody,
  validateCreateOrderInput,
  validateDateParam,
  validateOrderStatus,
} from "@/lib/validation";

const WINDOW_15_MIN = 15 * 60 * 1000;

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const today = getTodayWIB();

    const isAdminLike = user.role === "admin" || user.role === "superadmin";
    // Kasir hanya bisa lihat pesanan hari ini; Admin bisa filter rentang tanggal bebas
    const dateFrom = isAdminLike
      ? validateDateParam(searchParams.get("dateFrom"), today)
      : today;
    const dateTo = isAdminLike
      ? validateDateParam(searchParams.get("dateTo"), today)
      : today;
    const statusParam = validateOrderStatus(searchParams.get("status"));
    const limit = clampLimit(searchParams.get("limit"), 200, 1, 500);

    const orders = await getDb().listOrders(user.storeId, {
      dateFrom,
      dateTo,
      status: statusParam,
      limit,
    });
    const safeOrders = isAdminLike
      ? orders
      : orders.map((o) => ({
          ...o,
          items: o.items.map((it) => ({ ...it, costPrice: undefined })),
        }));

    return NextResponse.json({ orders: safeOrders, dateFrom, dateTo });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth();

    await enforceRateLimit({
      key: `order:create:${getClientIp(request)}:${user.userId}`,
      maxAttempts: 120,
      windowMs: WINDOW_15_MIN,
      message: "Terlalu banyak transaksi dalam waktu singkat. Coba sebentar lagi.",
    });

    const body = await parseJsonBody(request);
    const input = validateCreateOrderInput(body);
    const order = await getDb().createOrder(user.storeId, input, user);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
