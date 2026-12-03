import { DIRECT_CHANNEL } from "./channels";
import { toWIBDateKey } from "./format";
import type { Order, Shift, ShiftCashMovement, ShiftSummary } from "./types";

export const CASH_DENOMINATIONS = [
  100_000,
  50_000,
  20_000,
  10_000,
  5_000,
  2_000,
  1_000,
  500,
] as const;

export const CASH_OUT_REASONS = [
  "Beli bahan",
  "Es batu",
  "Gas",
  "Lainnya",
] as const;

export const CASH_IN_REASONS = [
  "Tambah modal",
  "Kembalian",
  "Lainnya",
] as const;

export function isShiftStale(shift: Pick<Shift, "openedAt" | "status">): boolean {
  if (shift.status !== "open") return false;
  const openedDay = toWIBDateKey(shift.openedAt);
  const today = toWIBDateKey(new Date().toISOString());
  if (openedDay < today) return true;
  const elapsedMs = Date.now() - new Date(shift.openedAt).getTime();
  return elapsedMs > 14 * 60 * 60 * 1000;
}

export function computeShiftSummary(
  openingCash: number,
  shiftOrders: Pick<
    Order,
    "status" | "totalAmount" | "paymentMethod" | "channel" | "channelName"
  >[],
  movements: ShiftCashMovement[]
): ShiftSummary {
  let totalOrders = 0;
  let cancelledOrders = 0;
  let totalRevenue = 0;
  let cashSales = 0;
  let cashOrders = 0;
  let qrisSales = 0;
  let qrisOrders = 0;
  let cashRefundTotal = 0;
  let cashRefundCount = 0;

  const platformMap = new Map<
    string,
    { channel: string; channelName: string; orders: number; revenue: number }
  >();

  for (const order of shiftOrders) {
    if (order.status === "cancelled") {
      cancelledOrders += 1;
      if (order.paymentMethod === "cash") {
        // Order was completed then cancelled -> net cash effect is 0 (not counted in cashSales)
        cashRefundTotal += order.totalAmount;
        cashRefundCount += 1;
      }
      continue;
    }

    totalOrders += 1;
    totalRevenue += order.totalAmount;

    if (order.paymentMethod === "cash") {
      cashSales += order.totalAmount;
      cashOrders += 1;
    } else if (order.paymentMethod === "qris") {
      qrisSales += order.totalAmount;
      qrisOrders += 1;
    } else {
      const ch = order.channel || DIRECT_CHANNEL;
      const existing = platformMap.get(ch) ?? {
        channel: ch,
        channelName: order.channelName || ch,
        orders: 0,
        revenue: 0,
      };
      existing.orders += 1;
      existing.revenue += order.totalAmount;
      platformMap.set(ch, existing);
    }
  }

  let cashInTotal = 0;
  let cashOutTotal = 0;
  let cashOutCount = 0;
  for (const m of movements) {
    if (m.type === "in") {
      cashInTotal += m.amount;
    } else {
      cashOutTotal += m.amount;
      cashOutCount += 1;
    }
  }

  // Note: cancelled cash orders are excluded from cashSales above, so we do not double-subtract cashRefundTotal.
  const expectedCash = openingCash + cashSales + cashInTotal - cashOutTotal;

  return {
    totalOrders,
    cancelledOrders,
    totalRevenue,
    cashSales,
    cashOrders,
    qrisSales,
    qrisOrders,
    platformBreakdown: Array.from(platformMap.values()).sort(
      (a, b) => b.revenue - a.revenue
    ),
    cashInTotal,
    cashOutTotal,
    cashOutCount,
    cashRefundTotal,
    cashRefundCount,
    expectedCash,
  };
}
