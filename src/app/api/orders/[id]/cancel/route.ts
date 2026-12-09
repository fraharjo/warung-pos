import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";

const WINDOW_15_MIN = 15 * 60 * 1000;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    // Hanya Admin yang boleh membatalkan pesanan
    const admin = await requireAdmin();

    await enforceRateLimit({
      key: `order:cancel:${getClientIp(request)}:${admin.userId}`,
      maxAttempts: 30,
      windowMs: WINDOW_15_MIN,
      message: "Terlalu banyak pembatalan dalam waktu singkat. Coba sebentar lagi.",
    });

    const { id } = await context.params;
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new AppError("ID pesanan tidak valid", 400);
    }

    let reason = "";
    try {
      const body = (await request.json()) as { reason?: unknown };
      if (typeof body.reason === "string") {
        reason = body.reason.trim().slice(0, 200);
      }
    } catch {
      reason = "";
    }

    const order = await getDb().cancelOrder(admin.storeId, orderId, reason, admin);
    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
