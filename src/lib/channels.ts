import type {
  ChannelSalesSummary,
  Order,
  PlatformConfig,
  StoreSettings,
} from "./types";

export const DIRECT_CHANNEL = "direct";
export const DIRECT_CHANNEL_NAME = "Langsung";

export const DEFAULT_PLATFORMS: PlatformConfig[] = [
  { slug: "gofood", name: "GoFood", commissionPct: 20, markupPct: 0, isActive: true },
  { slug: "grabfood", name: "GrabFood", commissionPct: 20, markupPct: 0, isActive: true },
  { slug: "shopeefood", name: "ShopeeFood", commissionPct: 20, markupPct: 0, isActive: true },
];

export function computeChannelPrice(
  basePrice: number,
  markupPct: number,
  overridePrice?: number
): number {
  if (
    typeof overridePrice === "number" &&
    Number.isFinite(overridePrice) &&
    overridePrice > 0
  ) {
    return Math.round(overridePrice);
  }
  if (!Number.isFinite(markupPct) || markupPct <= 0) return basePrice;
  const raw = basePrice * (1 + markupPct / 100);
  return Math.round(raw / 500) * 500;
}

export function getMenuChannelPrice(
  menu: { price: number; platformPrices?: Record<string, number> },
  channel: string,
  markupPct: number,
  variantPrice?: number
): number {
  const basePrice =
    typeof variantPrice === "number" && Number.isFinite(variantPrice)
      ? variantPrice
      : menu.price;
  if (!channel || channel === DIRECT_CHANNEL) return basePrice;
  // Platform price overrides apply to base menu price; variants use platform markupPct
  const override =
    variantPrice === undefined ? menu.platformPrices?.[channel] : undefined;
  return computeChannelPrice(basePrice, markupPct, override);
}

export function paymentLabel(
  order: Pick<Order, "paymentMethod" | "channelName">
): string {
  if (order.paymentMethod === "platform") return order.channelName;
  return order.paymentMethod === "cash" ? "Tunai" : "QRIS";
}

export function computeCommission(total: number, pct: number): number {
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return Math.round((total * pct) / 100);
}

export function isPlatformOrder(order: Pick<Order, "channel">): boolean {
  return order.channel !== DIRECT_CHANNEL;
}

export function resolvePlatform(
  settings: Pick<StoreSettings, "platforms">,
  slug: string
): PlatformConfig | null {
  return settings.platforms.find((p) => p.slug === slug) ?? null;
}

export function buildChannelBreakdown(
  completed: Order[]
): ChannelSalesSummary[] {
  const map = new Map<string, ChannelSalesSummary>();
  for (const order of completed) {
    const channel = order.channel || DIRECT_CHANNEL;
    const entry = map.get(channel) ?? {
      channel,
      channelName:
        channel === DIRECT_CHANNEL
          ? DIRECT_CHANNEL_NAME
          : order.channelName || channel,
      orders: 0,
      revenue: 0,
      commission: 0,
      net: 0,
    };
    const commission = computeCommission(
      order.totalAmount,
      order.commissionPct ?? 0
    );
    entry.orders += 1;
    entry.revenue += order.totalAmount;
    entry.commission += commission;
    entry.net += order.totalAmount - commission;
    map.set(channel, entry);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.channel === DIRECT_CHANNEL) return -1;
    if (b.channel === DIRECT_CHANNEL) return 1;
    return b.revenue - a.revenue;
  });
}
