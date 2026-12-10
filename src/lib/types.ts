export type UserRole = "superadmin" | "admin" | "kasir";

export type StorePlan = "trial" | "pro" | "lifetime";

export interface PlatformSettings {
  supportWa: string;
}

export interface Store {
  id: number;
  name: string;
  slug: string;
  plan: StorePlan;
  expiresAt: string | null;
  suspendReason: string;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
  ownerId?: number;
  ownerName?: string;
  ownerUsername?: string;
  ownerEmail?: string;
  usersCount?: number;
  menusCount?: number;
  ordersCount?: number;
  totalRevenue?: number;
  lastOrderAt?: string | null;
}

export interface RegisterStoreInput {
  storeName: string;
  ownerName: string;
  email: string;
  username: string;
  password: string;
  seedSampleMenus?: boolean;
}

export type MenuCategory = string;

export interface CategoryItem {
  slug: string;
  name: string;
  sortOrder: number;
}

export type ShiftStatus = "open" | "closed";
export type CashMovementType = "out" | "in";

export interface ShiftCashMovement {
  id: number;
  shiftId: number;
  type: CashMovementType;
  amount: number;
  reason: string;
  note: string;
  createdById: number;
  createdByName: string;
  createdAt: string;
}

export interface ShiftAdjustment {
  id: number;
  shiftId: number;
  amountDelta: number;
  reason: string;
  createdById: number;
  createdByName: string;
  createdAt: string;
}

export interface ShiftSummary {
  totalOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  cashSales: number;
  cashOrders: number;
  qrisSales: number;
  qrisOrders: number;
  platformBreakdown: Array<{
    channel: string;
    channelName: string;
    orders: number;
    revenue: number;
  }>;
  cashInTotal: number;
  cashOutTotal: number;
  cashOutCount: number;
  cashRefundTotal: number;
  cashRefundCount: number;
  expectedCash: number;
}

export interface Shift {
  id: number;
  shiftNumber: number;
  cashierId: number;
  cashierName: string;
  openedAt: string;
  closedAt: string | null;
  closedById: number | null;
  closedByName: string | null;
  openingCash: number;
  expectedCash: number | null;
  actualCash: number | null;
  discrepancy: number | null;
  retainedCash: number | null;
  depositCash: number | null;
  notes: string;
  status: ShiftStatus;
  forceClosed: boolean;
  movements: ShiftCashMovement[];
  adjustments: ShiftAdjustment[];
  summary: ShiftSummary;
}

export interface OpenShiftInput {
  openingCash: number;
}

export interface CreateCashMovementInput {
  type: CashMovementType;
  amount: number;
  reason: string;
  note?: string;
}

export interface CloseShiftInput {
  actualCash: number;
  retainedCash: number;
  notes?: string;
  forceClose?: boolean;
}

export interface CreateShiftAdjustmentInput {
  amountDelta: number;
  reason: string;
}

export type PaymentMethod = "cash" | "qris" | "platform";

export interface PlatformConfig {
  slug: string;
  name: string;
  commissionPct: number;
  markupPct: number;
  isActive?: boolean;
}

export type OrderStatus = "completed" | "cancelled";

export type StockLogReason = "restock" | "sale" | "cancel" | "adjustment";

export interface User {
  id: number;
  storeId: number;
  username: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface UserRecord extends User {
  passwordHash: string;
  passwordChangedAt?: string | null;
}

export interface SessionUser {
  userId: number;
  storeId: number;
  username: string;
  email?: string;
  name: string;
  role: UserRole;
}

export interface MenuBundleItem {
  menuId: number;
  quantity: number;
}

export interface MenuVariant {
  name: string;
  price: number;
  costPrice?: number;
}

export interface Menu {
  id: number;
  name: string;
  category: MenuCategory;
  price: number;
  costPrice?: number;
  variants?: MenuVariant[];
  trackStock: boolean;
  stock: number;
  dailyOpeningStock?: number;
  dailyOpeningDate?: string;
  isActive: boolean;
  isArchived?: boolean;
  platformPrices?: Record<string, number>;
  bundleItems?: MenuBundleItem[];
  sortOrder: number;
  imageUrl?: string;
  createdAt: string;
}

export interface OrderItem {
  id: number;
  orderId: number;
  menuId: number;
  menuName: string;
  category: MenuCategory;
  price: number;
  costPrice?: number;
  quantity: number;
  subtotal: number;
  notes?: string;
}

export interface Order {
  id: number;
  orderNumber: string;
  customerName: string;
  cashierId: number;
  cashierName: string;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  changeAmount: number;
  status: OrderStatus;
  notes: string;
  channel: string;
  channelName: string;
  externalRef: string;
  commissionPct: number;
  shiftId: number | null;
  cancelReason: string | null;
  cancelledByName: string | null;
  cancelledAt: string | null;
  createdAt: string;
  items: OrderItem[];
}

export interface StockLog {
  id: number;
  menuId: number;
  menuName: string;
  changeAmount: number;
  stockAfter: number;
  reason: StockLogReason;
  note: string;
  createdByName: string;
  createdAt: string;
}

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  storeLogo: string;
  qrisImage: string;
  quickNotes: string[];
  platforms: PlatformConfig[];
  blindShiftClose: boolean;
  enableShift: boolean;
  enableStock: boolean;
  enableOjol: boolean;
  enableKitchenTicket: boolean;
}

export interface MenuSalesSummary {
  menuId: number;
  menuName: string;
  category: MenuCategory;
  trackStock: boolean;
  currentStock: number;
  quantitySold: number;
  totalRevenue: number;
  totalCost: number;
  grossProfit: number;
}

export interface ChannelSalesSummary {
  channel: string;
  channelName: string;
  orders: number;
  revenue: number;
  commission: number;
  net: number;
}

export interface DailySalesPoint {
  date: string;
  revenue: number;
  orders: number;
}

export interface BusiestHourSummary {
  hour: number;
  label: string;
  orders: number;
  revenue: number;
}

export interface PreviousPeriodComparison {
  dateFrom: string;
  dateTo: string;
  totalRevenue: number;
  totalOrders: number;
  netRevenue: number;
  revenueChangePct: number | null;
  ordersChangePct: number | null;
}

export interface SalesReport {
  dateFrom: string;
  dateTo: string;
  totalRevenue: number;
  totalOrders: number;
  cancelledOrders: number;
  averageOrderValue: number;
  busiestHour: BusiestHourSummary | null;
  previousPeriod: PreviousPeriodComparison;
  cashRevenue: number;
  qrisRevenue: number;
  cashOrders: number;
  qrisOrders: number;
  platformRevenue: number;
  platformOrders: number;
  totalCommission: number;
  netRevenue: number;
  totalCost: number;
  grossProfit: number;
  grossMarginPct: number | null;
  channelBreakdown: ChannelSalesSummary[];
  menuSales: MenuSalesSummary[];
  dailyBreakdown: DailySalesPoint[];
}

export interface CreateOrderInput {
  customerName?: string;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  notes?: string;
  channel?: string;
  externalRef?: string;
  items: Array<{
    menuId: number;
    quantity: number;
    variantName?: string;
    notes?: string;
  }>;
}

export interface CreateMenuInput {
  name: string;
  category: MenuCategory;
  price: number;
  costPrice?: number;
  variants?: MenuVariant[];
  trackStock: boolean;
  stock?: number;
  sortOrder?: number;
  imageUrl?: string;
  platformPrices?: Record<string, number>;
  bundleItems?: MenuBundleItem[];
}

export interface UpdateMenuInput {
  name?: string;
  category?: MenuCategory;
  price?: number;
  costPrice?: number;
  variants?: MenuVariant[];
  trackStock?: boolean;
  isActive?: boolean;
  isArchived?: boolean;
  sortOrder?: number;
  imageUrl?: string;
  platformPrices?: Record<string, number>;
  bundleItems?: MenuBundleItem[];
}

export interface AdjustStockInput {
  menuId: number;
  changeAmount: number;
  reason: "restock" | "adjustment";
  note?: string;
}

export interface SetOpeningStockItem {
  menuId: number;
  openingStock: number;
}

export interface CreateUserInput {
  username: string;
  email?: string;
  name: string;
  password: string;
  role: UserRole;
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  password?: string;
  role?: UserRole;
  isActive?: boolean;
}
