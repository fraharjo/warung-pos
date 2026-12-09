import type {
  AdjustStockInput,
  CategoryItem,
  CloseShiftInput,
  CreateCashMovementInput,
  CreateMenuInput,
  CreateOrderInput,
  CreateShiftAdjustmentInput,
  CreateUserInput,
  Menu,
  OpenShiftInput,
  Order,
  OrderStatus,
  PlatformSettings,
  RegisterStoreInput,
  SalesReport,
  SessionUser,
  SetOpeningStockItem,
  Shift,
  ShiftAdjustment,
  ShiftCashMovement,
  StockLog,
  Store,
  StorePlan,
  StoreSettings,
  UpdateMenuInput,
  UpdateUserInput,
  User,
  UserRecord,
} from "../types";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface DatabaseAdapter {
  // Global Stores & Registration (Multi-Tenant + Super Admin)
  registerStore(input: RegisterStoreInput): Promise<{ store: Store; user: User }>;
  listStores(): Promise<Store[]>;
  getStoreById(storeId: number): Promise<Store | null>;
  updateStore(
    storeId: number,
    input: {
      isActive?: boolean;
      name?: string;
      plan?: StorePlan;
      expiresAt?: string | null;
      suspendReason?: string;
    }
  ): Promise<Store>;
  deleteStore(storeId: number): Promise<void>;
  resetStoreOwnerPassword(storeId: number, newPassword: string): Promise<User>;
  changeOwnPassword(
    userId: number,
    currentPassword: string,
    newPassword: string
  ): Promise<User>;
  getPlatformSettings(): Promise<PlatformSettings>;
  updatePlatformSettings(
    input: Partial<PlatformSettings>
  ): Promise<PlatformSettings>;

  // Users & Auth
  findUserByUsername(identifier: string): Promise<UserRecord | null>;
  findUserById(id: number): Promise<UserRecord | null>;
  createPasswordResetToken(
    userId: number,
    tokenHash: string,
    expiresAtIso: string
  ): Promise<void>;
  getPasswordResetTokenStatus(
    tokenHash: string
  ): Promise<"valid" | "used" | "expired" | "invalid">;
  consumePasswordResetToken(
    tokenHash: string,
    newPassword: string
  ): Promise<User>;
  listUsers(storeId: number): Promise<User[]>;
  createUser(storeId: number, input: CreateUserInput): Promise<User>;
  updateUser(
    storeId: number,
    id: number,
    input: UpdateUserInput,
    actorId: number
  ): Promise<User>;
  deleteUser(storeId: number, id: number, actorId: number): Promise<void>;

  // Security / Rate Limiting
  checkRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number
  ): Promise<RateLimitResult>;

  // Categories
  listCategories(storeId: number): Promise<CategoryItem[]>;
  createCategory(storeId: number, name: string): Promise<CategoryItem>;
  deleteCategory(storeId: number, slug: string): Promise<void>;

  // Menus
  listMenus(
    storeId: number,
    includeInactive?: boolean,
    includeArchived?: boolean
  ): Promise<Menu[]>;
  createMenu(
    storeId: number,
    input: CreateMenuInput,
    actor: SessionUser
  ): Promise<Menu>;
  updateMenu(
    storeId: number,
    id: number,
    input: UpdateMenuInput
  ): Promise<Menu>;
  deleteMenu(storeId: number, id: number): Promise<void>;
  reorderMenus(storeId: number, orderedIds: number[]): Promise<void>;

  // Stock
  adjustStock(
    storeId: number,
    input: AdjustStockInput,
    actor: SessionUser
  ): Promise<Menu>;
  adjustStockBatch(
    storeId: number,
    inputs: AdjustStockInput[],
    actor: SessionUser
  ): Promise<Menu[]>;
  setDailyOpeningStock(
    storeId: number,
    items: SetOpeningStockItem[],
    actor: SessionUser
  ): Promise<Menu[]>;
  listStockLogs(storeId: number, limit?: number): Promise<StockLog[]>;

  // Orders
  createOrder(
    storeId: number,
    input: CreateOrderInput,
    actor: SessionUser
  ): Promise<Order>;
  listOrders(
    storeId: number,
    filters?: {
      dateFrom?: string;
      dateTo?: string;
      status?: OrderStatus | "all";
      limit?: number;
    }
  ): Promise<Order[]>;
  getOrderById(storeId: number, id: number): Promise<Order | null>;
  cancelOrder(
    storeId: number,
    id: number,
    reason: string,
    actor: SessionUser
  ): Promise<Order>;

  // Reports & Settings
  getSalesReport(
    storeId: number,
    dateFrom: string,
    dateTo: string
  ): Promise<SalesReport>;
  getSettings(storeId: number): Promise<StoreSettings>;
  updateSettings(
    storeId: number,
    settings: Partial<StoreSettings>
  ): Promise<StoreSettings>;

  // Shifts (Buka / Tutup Kasir)
  getActiveShift(storeId: number): Promise<Shift | null>;
  getLastClosedShift(storeId: number): Promise<Shift | null>;
  listShifts(storeId: number, limit?: number): Promise<Shift[]>;
  openShift(
    storeId: number,
    input: OpenShiftInput,
    actor: SessionUser
  ): Promise<Shift>;
  addCashMovement(
    storeId: number,
    shiftId: number,
    input: CreateCashMovementInput,
    actor: SessionUser
  ): Promise<ShiftCashMovement>;
  closeShift(
    storeId: number,
    shiftId: number,
    input: CloseShiftInput,
    actor: SessionUser
  ): Promise<Shift>;
  addShiftAdjustment(
    storeId: number,
    shiftId: number,
    input: CreateShiftAdjustmentInput,
    actor: SessionUser
  ): Promise<ShiftAdjustment>;

  // Demo Maintenance (Store #1 only)
  resetDemoData(): Promise<void>;
}
