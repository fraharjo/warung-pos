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
  SalesReport,
  SessionUser,
  SetOpeningStockItem,
  Shift,
  ShiftAdjustment,
  ShiftCashMovement,
  StockLog,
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
  // Users & Auth
  findUserByUsername(username: string): Promise<UserRecord | null>;
  findUserById(id: number): Promise<UserRecord | null>;
  listUsers(): Promise<User[]>;
  createUser(input: CreateUserInput): Promise<User>;
  updateUser(id: number, input: UpdateUserInput, actorId: number): Promise<User>;
  deleteUser(id: number, actorId: number): Promise<void>;

  // Security / Rate Limiting
  checkRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number
  ): Promise<RateLimitResult>;

  // Categories
  listCategories(): Promise<CategoryItem[]>;
  createCategory(name: string): Promise<CategoryItem>;
  deleteCategory(slug: string): Promise<void>;

  // Menus
  listMenus(includeInactive?: boolean, includeArchived?: boolean): Promise<Menu[]>;
  createMenu(input: CreateMenuInput, actor: SessionUser): Promise<Menu>;
  updateMenu(id: number, input: UpdateMenuInput): Promise<Menu>;
  deleteMenu(id: number): Promise<void>;
  reorderMenus(orderedIds: number[]): Promise<void>;

  // Stock
  adjustStock(input: AdjustStockInput, actor: SessionUser): Promise<Menu>;
  adjustStockBatch(inputs: AdjustStockInput[], actor: SessionUser): Promise<Menu[]>;
  setDailyOpeningStock(
    items: SetOpeningStockItem[],
    actor: SessionUser
  ): Promise<Menu[]>;
  listStockLogs(limit?: number): Promise<StockLog[]>;

  // Orders
  createOrder(input: CreateOrderInput, actor: SessionUser): Promise<Order>;
  listOrders(filters?: {
    dateFrom?: string;
    dateTo?: string;
    status?: OrderStatus | "all";
    limit?: number;
  }): Promise<Order[]>;
  getOrderById(id: number): Promise<Order | null>;
  cancelOrder(id: number, reason: string, actor: SessionUser): Promise<Order>;

  // Reports & Settings
  getSalesReport(dateFrom: string, dateTo: string): Promise<SalesReport>;
  getSettings(): Promise<StoreSettings>;
  updateSettings(settings: Partial<StoreSettings>): Promise<StoreSettings>;

  // Shifts (Buka / Tutup Kasir)
  getActiveShift(): Promise<Shift | null>;
  getLastClosedShift(): Promise<Shift | null>;
  listShifts(limit?: number): Promise<Shift[]>;
  openShift(input: OpenShiftInput, actor: SessionUser): Promise<Shift>;
  addCashMovement(
    shiftId: number,
    input: CreateCashMovementInput,
    actor: SessionUser
  ): Promise<ShiftCashMovement>;
  closeShift(
    shiftId: number,
    input: CloseShiftInput,
    actor: SessionUser
  ): Promise<Shift>;
  addShiftAdjustment(
    shiftId: number,
    input: CreateShiftAdjustmentInput,
    actor: SessionUser
  ): Promise<ShiftAdjustment>;

  // Demo Maintenance
  resetDemoData(): Promise<void>;
}
