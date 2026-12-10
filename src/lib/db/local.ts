import fs from "fs/promises";
import path from "path";
import { hashPassword, verifyPassword } from "../auth";
import { AppError } from "../errors";
import {
  getPreviousPeriodRange,
  getTodayWIB,
  getWIBDateRange,
  slugifyCategory,
  toWIBDateKey,
  toWIBHour,
} from "../format";
import type {
  AdjustStockInput,
  BusiestHourSummary,
  CategoryItem,
  CloseShiftInput,
  CreateCashMovementInput,
  CreateMenuInput,
  CreateOrderInput,
  CreateShiftAdjustmentInput,
  CreateUserInput,
  Menu,
  MenuSalesSummary,
  OpenShiftInput,
  Order,
  OrderItem,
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
import { computeShiftSummary } from "../shifts";
import type { DatabaseAdapter, RateLimitResult } from "./interface";
import {
  buildChannelBreakdown,
  DEFAULT_PLATFORMS,
  DIRECT_CHANNEL,
  DIRECT_CHANNEL_NAME,
  getMenuChannelPrice,
  resolvePlatform,
} from "../channels";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_MENUS,
  DEFAULT_QUICK_NOTES,
  DEFAULT_STORE_SETTINGS,
  STARTER_CATEGORIES,
} from "./seed";

interface StoredMenu extends Menu {
  storeId?: number;
}

interface StoredOrder extends Order {
  storeId?: number;
}

interface StoredStockLog extends StockLog {
  storeId?: number;
}

interface StoredShift {
  id: number;
  storeId?: number;
  shiftNumber?: number;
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
  status: "open" | "closed";
  forceClosed: boolean;
}

interface LocalStoreData {
  counters: {
    stores?: number;
    users: number;
    menus: number;
    orders: number;
    orderItems: number;
    stockLogs: number;
    shifts?: number;
    cashMovements?: number;
    shiftAdjustments?: number;
  };
  stores?: Store[];
  categories?: CategoryItem[];
  categoriesByStore?: Record<number, CategoryItem[]>;
  users: UserRecord[];
  menus: StoredMenu[];
  orders: StoredOrder[];
  stockLogs: StoredStockLog[];
  shifts?: StoredShift[];
  cashMovements?: ShiftCashMovement[];
  shiftAdjustments?: ShiftAdjustment[];
  passwordResetTokens?: Array<{
    userId: number;
    tokenHash: string;
    expiresAt: string;
    usedAt: string | null;
    createdAt: string;
  }>;
  settings: StoreSettings;
  settingsByStore?: Record<number, StoreSettings>;
  platformSettings?: PlatformSettings;
}

const DATA_DIR =
  process.env.LOCAL_DATA_DIR?.trim() || path.join(process.cwd(), ".local-data");
const DATA_FILE = path.join(DATA_DIR, "db.json");

function stripPassword(user: UserRecord): User {
  return {
    id: user.id,
    storeId: user.storeId || 1,
    username: user.username,
    email: user.email || "",
    name: user.name,
    role: user.role,
    isActive: user.isActive !== false,
    createdAt: user.createdAt,
  };
}

function buildInitialData(): LocalStoreData {
  const now = new Date().toISOString();
  const saUsername = (process.env.SUPERADMIN_USERNAME || "superadmin")
    .trim()
    .toLowerCase();
  const saPassword = process.env.SUPERADMIN_PASSWORD || "superadmin123";

  const stores: Store[] = [
    {
      id: 1,
      name: DEFAULT_STORE_SETTINGS.storeName,
      slug: "warung-pos",
      plan: "lifetime",
      expiresAt: null,
      suspendReason: "",
      isActive: true,
      isDemo: true,
      createdAt: now,
    },
  ];

  const users: UserRecord[] = [
    {
      id: 1,
      storeId: 1,
      username: "admin",
      email: "",
      name: "Admin Utama",
      role: "admin",
      isActive: true,
      passwordHash: hashPassword("admin123"),
      createdAt: now,
    },
    {
      id: 2,
      storeId: 1,
      username: "kasir",
      email: "",
      name: "Kasir 1",
      role: "kasir",
      isActive: true,
      passwordHash: hashPassword("kasir123"),
      createdAt: now,
    },
    {
      id: 3,
      storeId: 1,
      username: saUsername,
      email: "",
      name: "Super Admin",
      role: "superadmin",
      isActive: true,
      passwordHash: hashPassword(saPassword),
      createdAt: now,
    },
  ];

  const menus: StoredMenu[] = DEFAULT_MENUS.map((m, idx) => ({
    id: idx + 1,
    storeId: 1,
    name: m.name,
    category: m.category,
    price: m.price,
    trackStock: m.trackStock,
    stock: m.stock,
    isActive: true,
    sortOrder: m.sortOrder,
    createdAt: now,
  }));

  const stockLogs: StoredStockLog[] = menus
    .filter((m) => m.trackStock && m.stock > 0)
    .map((m, idx) => ({
      id: idx + 1,
      storeId: 1,
      menuId: m.id,
      menuName: m.name,
      changeAmount: m.stock,
      stockAfter: m.stock,
      reason: "restock",
      note: "Stok awal sistem",
      createdByName: "Sistem",
      createdAt: now,
    }));

  return {
    counters: {
      stores: 1,
      users: users.length,
      menus: menus.length,
      orders: 0,
      orderItems: 0,
      stockLogs: stockLogs.length,
    },
    stores,
    categoriesByStore: { 1: DEFAULT_CATEGORIES.map((c) => ({ ...c })) },
    users,
    menus,
    orders: [],
    stockLogs,
    settings: { ...DEFAULT_STORE_SETTINGS },
    settingsByStore: { 1: { ...DEFAULT_STORE_SETTINGS } },
  };
}

export class LocalJsonDatabase implements DatabaseAdapter {
  readonly adapterVersion = 24;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private rateLimits = new Map<string, { count: number; resetAt: number }>();

  private async readData(): Promise<LocalStoreData> {
    try {
      const raw = await fs.readFile(DATA_FILE, "utf8");
      const data = JSON.parse(raw) as LocalStoreData;
      const now = new Date().toISOString();
      if (!Array.isArray(data.stores) || data.stores.length === 0) {
        data.stores = [
          {
            id: 1,
            name: data.settings?.storeName || DEFAULT_STORE_SETTINGS.storeName,
            slug: "warung-pos",
            plan: "lifetime",
            expiresAt: null,
            suspendReason: "",
            isActive: true,
            isDemo: true,
            createdAt: now,
          },
        ];
      } else {
        for (const s of data.stores) {
          if (!s.plan) s.plan = "lifetime";
          if (s.expiresAt === undefined) s.expiresAt = null;
          if (s.suspendReason === undefined) s.suspendReason = "";
        }
      }
      data.counters.stores = Math.max(
        data.counters.stores ?? 1,
        ...data.stores.map((s) => s.id)
      );
      if (!data.settingsByStore) {
        data.settingsByStore = {
          1: { ...DEFAULT_STORE_SETTINGS, ...(data.settings ?? {}) },
        };
      }
      if (!data.categoriesByStore) {
        data.categoriesByStore = {
          1:
            Array.isArray(data.categories) && data.categories.length > 0
              ? data.categories
              : DEFAULT_CATEGORIES.map((c) => ({ ...c })),
        };
      }
      for (const u of data.users) {
        if (!u.storeId) u.storeId = 1;
        if (u.email === undefined) u.email = "";
        if (u.isActive === undefined) u.isActive = true;
      }
      if (!data.users.some((u) => u.role === "superadmin")) {
        const saUsername = (process.env.SUPERADMIN_USERNAME || "superadmin")
          .trim()
          .toLowerCase();
        const saPassword = process.env.SUPERADMIN_PASSWORD || "superadmin123";
        data.users.push({
          id: ++data.counters.users,
          storeId: 1,
          username: saUsername,
          email: "",
          name: "Super Admin",
          role: "superadmin",
          isActive: true,
          passwordHash: hashPassword(saPassword),
          createdAt: now,
        });
      }
      for (const m of data.menus) {
        if (!m.storeId) m.storeId = 1;
        if (m.isArchived === undefined) m.isArchived = false;
        if (!m.platformPrices) m.platformPrices = {};
        if (!Array.isArray(m.bundleItems)) m.bundleItems = [];
        if (!Array.isArray(m.variants)) m.variants = [];
        if (typeof m.costPrice !== "number") m.costPrice = 0;
      }
      for (const o of data.orders) {
        if (!o.storeId) o.storeId = 1;
        o.channel = o.channel || DIRECT_CHANNEL;
        o.channelName =
          o.channelName ||
          (o.channel === DIRECT_CHANNEL ? DIRECT_CHANNEL_NAME : o.channel);
        o.externalRef = o.externalRef ?? "";
        o.commissionPct = o.commissionPct ?? 0;
        o.shiftId = o.shiftId ?? null;
      }
      for (const l of data.stockLogs) {
        if (!l.storeId) l.storeId = 1;
      }
      data.shifts = Array.isArray(data.shifts) ? data.shifts : [];
      const shiftNumByStore = new Map<number, number>();
      for (const s of data.shifts) {
        if (!s.storeId) s.storeId = 1;
        if (!s.shiftNumber) {
          const next = (shiftNumByStore.get(s.storeId) ?? 0) + 1;
          s.shiftNumber = next;
          shiftNumByStore.set(s.storeId, next);
        } else {
          shiftNumByStore.set(
            s.storeId,
            Math.max(shiftNumByStore.get(s.storeId) ?? 0, s.shiftNumber)
          );
        }
      }
      data.cashMovements = Array.isArray(data.cashMovements)
        ? data.cashMovements
        : [];
      data.shiftAdjustments = Array.isArray(data.shiftAdjustments)
        ? data.shiftAdjustments
        : [];
      return data;
    } catch {
      const initial = buildInitialData();
      await this.writeData(initial);
      return initial;
    }
  }

  private async writeData(data: LocalStoreData): Promise<void> {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${DATA_FILE}.${Date.now()}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmpFile, DATA_FILE);
  }

  private withLock<T>(fn: (data: LocalStoreData) => Promise<T> | T): Promise<T> {
    const next = this.writeQueue.then(async () => {
      const data = await this.readData();
      const result = await fn(data);
      await this.writeData(data);
      return result;
    });
    this.writeQueue = next.catch(() => {});
    return next;
  }

  private getStoreSettingsObj(data: LocalStoreData, storeId: number): StoreSettings {
    if (!data.settingsByStore) {
      data.settingsByStore = { 1: { ...DEFAULT_STORE_SETTINGS, ...data.settings } };
    }
    if (!data.settingsByStore[storeId]) {
      const store = (data.stores ?? []).find((s) => s.id === storeId);
      data.settingsByStore[storeId] = {
        ...DEFAULT_STORE_SETTINGS,
        storeName: store?.name || DEFAULT_STORE_SETTINGS.storeName,
        storeAddress: "",
        storePhone: "",
      };
    }
    return data.settingsByStore[storeId];
  }

  async registerStore(
    input: RegisterStoreInput
  ): Promise<{ store: Store; user: User }> {
    return this.withLock((data) => {
      const username = input.username.trim().toLowerCase();
      const email = input.email.trim().toLowerCase();
      const storeName = input.storeName.trim();
      const ownerName = input.ownerName.trim();

      if (data.users.some((u) => u.username.toLowerCase() === username)) {
        throw new AppError("Username sudah digunakan. Pilih username lain.", 409);
      }
      if (data.users.some((u) => u.email && u.email.toLowerCase() === email)) {
        throw new AppError(
          "Email sudah terdaftar. Silakan login atau pakai email lain.",
          409
        );
      }

      const now = new Date().toISOString();
      const storeId = (data.counters.stores ?? 1) + 1;
      data.counters.stores = storeId;
      const baseSlug = slugifyCategory(storeName) || "warung";
      let slug = baseSlug;
      if ((data.stores ?? []).some((s) => s.slug === slug)) {
        slug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;
      }

      const store: Store = {
        id: storeId,
        name: storeName,
        slug,
        plan: "trial",
        expiresAt: new Date(
          Date.now() + 14 * 24 * 60 * 60 * 1000
        ).toISOString(),
        suspendReason: "",
        isActive: true,
        isDemo: false,
        createdAt: now,
      };
      data.stores = data.stores ?? [];
      data.stores.push(store);

      data.settingsByStore = data.settingsByStore ?? {};
      data.settingsByStore[storeId] = {
        ...DEFAULT_STORE_SETTINGS,
        storeName,
        storeAddress: "",
        storePhone: "",
        quickNotes: [...DEFAULT_QUICK_NOTES],
        platforms: DEFAULT_PLATFORMS.map((p) => ({ ...p })),
      };

      const user: UserRecord = {
        id: ++data.counters.users,
        storeId,
        username,
        email,
        name: ownerName,
        role: "admin",
        isActive: true,
        passwordHash: hashPassword(input.password),
        createdAt: now,
      };
      data.users.push(user);

      data.categoriesByStore = data.categoriesByStore ?? {};
      data.categoriesByStore[storeId] = (
        input.seedSampleMenus ? DEFAULT_CATEGORIES : STARTER_CATEGORIES
      ).map((c) => ({ ...c }));

      if (input.seedSampleMenus) {
        for (const m of DEFAULT_MENUS) {
          const menu: StoredMenu = {
            id: ++data.counters.menus,
            storeId,
            name: m.name,
            category: m.category,
            price: m.price,
            trackStock: m.trackStock,
            stock: m.stock,
            isActive: true,
            isArchived: false,
            platformPrices: {},
            bundleItems: [],
            sortOrder: m.sortOrder,
            imageUrl: "",
            createdAt: now,
          };
          data.menus.push(menu);
          if (menu.trackStock && menu.stock > 0) {
            data.stockLogs.push({
              id: ++data.counters.stockLogs,
              storeId,
              menuId: menu.id,
              menuName: menu.name,
              changeAmount: menu.stock,
              stockAfter: menu.stock,
              reason: "restock",
              note: "Stok awal contoh",
              createdByName: "Sistem",
              createdAt: now,
            });
          }
        }
      }

      return { store, user: stripPassword(user) };
    });
  }

  async listStores(): Promise<Store[]> {
    const data = await this.readData();
    return (data.stores ?? []).map((s) => {
      const storeUsers = data.users.filter(
        (u) => (u.storeId || 1) === s.id && u.role !== "superadmin"
      );
      const owner = storeUsers.find((u) => u.role === "admin");
      const storeMenus = data.menus.filter(
        (m) => (m.storeId || 1) === s.id && !m.isArchived
      );
      const allStoreOrders = data.orders.filter(
        (o) => (o.storeId || 1) === s.id
      );
      const storeOrders = allStoreOrders.filter(
        (o) => o.status === "completed"
      );
      const lastOrderAt =
        allStoreOrders.length > 0
          ? allStoreOrders.reduce(
              (latest, o) => (o.createdAt > latest ? o.createdAt : latest),
              allStoreOrders[0].createdAt
            )
          : null;
      return {
        ...s,
        ownerId: owner?.id,
        ownerName: owner?.name,
        ownerUsername: owner?.username,
        ownerEmail: owner?.email,
        usersCount: storeUsers.length,
        menusCount: storeMenus.length,
        ordersCount: storeOrders.length,
        totalRevenue: storeOrders.reduce((sum, o) => sum + o.totalAmount, 0),
        lastOrderAt,
      };
    });
  }

  async getStoreById(storeId: number): Promise<Store | null> {
    const data = await this.readData();
    return (data.stores ?? []).find((s) => s.id === storeId) ?? null;
  }

  async updateStore(
    storeId: number,
    input: {
      isActive?: boolean;
      name?: string;
      plan?: StorePlan;
      expiresAt?: string | null;
      suspendReason?: string;
    }
  ): Promise<Store> {
    return this.withLock((data) => {
      const store = (data.stores ?? []).find((s) => s.id === storeId);
      if (!store) throw new AppError("Warung tidak ditemukan", 404);
      if (store.id === 1 && input.isActive === false) {
        throw new AppError("Warung utama (#1) tidak dapat dinonaktifkan", 400);
      }
      if (input.isActive !== undefined) {
        store.isActive = Boolean(input.isActive);
        if (store.isActive && input.suspendReason === undefined) {
          store.suspendReason = "";
        }
      }
      if (input.plan !== undefined) store.plan = input.plan;
      if (input.expiresAt !== undefined) store.expiresAt = input.expiresAt;
      if (input.suspendReason !== undefined) {
        store.suspendReason = input.suspendReason.trim().slice(0, 200);
      }
      if (input.name?.trim()) {
        store.name = input.name.trim();
        const st = this.getStoreSettingsObj(data, storeId);
        st.storeName = store.name;
      }
      return { ...store };
    });
  }

  async deleteStore(storeId: number): Promise<void> {
    if (storeId === 1) {
      throw new AppError("Warung utama (#1) tidak dapat dihapus", 400);
    }
    return this.withLock((data) => {
      const idx = (data.stores ?? []).findIndex((s) => s.id === storeId);
      if (idx === -1) throw new AppError("Warung tidak ditemukan", 404);
      const shiftIds = new Set(
        (data.shifts ?? [])
          .filter((s) => (s.storeId || 1) === storeId)
          .map((s) => s.id)
      );
      data.shifts = (data.shifts ?? []).filter((s) => (s.storeId || 1) !== storeId);
      data.cashMovements = (data.cashMovements ?? []).filter(
        (m) => !shiftIds.has(m.shiftId)
      );
      data.shiftAdjustments = (data.shiftAdjustments ?? []).filter(
        (a) => !shiftIds.has(a.shiftId)
      );
      data.orders = data.orders.filter((o) => (o.storeId || 1) !== storeId);
      data.stockLogs = data.stockLogs.filter((l) => (l.storeId || 1) !== storeId);
      data.menus = data.menus.filter((m) => (m.storeId || 1) !== storeId);
      data.users = data.users.filter(
        (u) => (u.storeId || 1) !== storeId || u.role === "superadmin"
      );
      if (data.categoriesByStore) delete data.categoriesByStore[storeId];
      if (data.settingsByStore) delete data.settingsByStore[storeId];
      data.stores!.splice(idx, 1);
    });
  }

  async resetStoreOwnerPassword(
    storeId: number,
    newPassword: string
  ): Promise<User> {
    if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
      throw new AppError("Password baru harus 4–128 karakter", 400);
    }
    return this.withLock((data) => {
      const owner = data.users.find(
        (u) => (u.storeId || 1) === storeId && u.role === "admin"
      );
      if (!owner) {
        throw new AppError("Akun admin/pemilik warung tidak ditemukan", 404);
      }
      owner.passwordHash = hashPassword(newPassword);
      owner.passwordChangedAt = new Date().toISOString();
      owner.isActive = true;
      return stripPassword(owner);
    });
  }

  async changeOwnPassword(
    userId: number,
    currentPassword: string,
    newPassword: string
  ): Promise<User> {
    if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
      throw new AppError("Password baru harus 4–128 karakter", 400);
    }
    return this.withLock((data) => {
      const user = data.users.find((u) => u.id === userId);
      if (!user) throw new AppError("Pengguna tidak ditemukan", 404);
      if (!verifyPassword(currentPassword, user.passwordHash)) {
        throw new AppError("Password saat ini tidak sesuai", 400);
      }
      user.passwordHash = hashPassword(newPassword);
      user.passwordChangedAt = new Date().toISOString();
      return stripPassword(user);
    });
  }

  async getPlatformSettings(): Promise<PlatformSettings> {
    const data = await this.readData();
    const dbWa = data.platformSettings?.supportWa?.trim() || "";
    return {
      supportWa: dbWa || process.env.NEXT_PUBLIC_SUPPORT_WA?.trim() || "",
    };
  }

  async updatePlatformSettings(
    input: Partial<PlatformSettings>
  ): Promise<PlatformSettings> {
    return this.withLock((data) => {
      const cur = data.platformSettings?.supportWa ?? "";
      const nextSupportWa =
        input.supportWa !== undefined
          ? input.supportWa.trim().slice(0, 40)
          : cur;
      data.platformSettings = { supportWa: nextSupportWa };
      return { supportWa: nextSupportWa };
    });
  }

  async findUserByUsername(identifier: string): Promise<UserRecord | null> {
    const data = await this.readData();
    const normalized = identifier.trim().toLowerCase();
    return (
      data.users.find(
        (u) =>
          u.username.toLowerCase() === normalized ||
          (u.email && u.email.toLowerCase() === normalized)
      ) ?? null
    );
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    const data = await this.readData();
    return data.users.find((u) => u.id === id) ?? null;
  }

  async createPasswordResetToken(
    userId: number,
    tokenHash: string,
    expiresAtIso: string
  ): Promise<void> {
    return this.withLock((data) => {
      const now = new Date().toISOString();
      data.passwordResetTokens = data.passwordResetTokens ?? [];
      for (const t of data.passwordResetTokens) {
        if (t.userId === userId && !t.usedAt) {
          t.usedAt = now;
        }
      }
      data.passwordResetTokens.push({
        userId,
        tokenHash,
        expiresAt: expiresAtIso,
        usedAt: null,
        createdAt: now,
      });
    });
  }

  async getPasswordResetTokenStatus(
    tokenHash: string
  ): Promise<"valid" | "used" | "expired" | "invalid"> {
    const data = await this.readData();
    const tok = (data.passwordResetTokens ?? []).find(
      (t) => t.tokenHash === tokenHash
    );
    if (!tok) return "invalid";
    if (tok.usedAt) return "used";
    if (new Date(tok.expiresAt).getTime() < Date.now()) return "expired";
    return "valid";
  }

  async consumePasswordResetToken(
    tokenHash: string,
    newPassword: string
  ): Promise<User> {
    return this.withLock((data) => {
      const tokens = data.passwordResetTokens ?? [];
      const tok = tokens.find((t) => t.tokenHash === tokenHash);
      if (!tok) {
        throw new AppError("Link reset password tidak valid atau sudah kadaluarsa", 400);
      }
      if (tok.usedAt) {
        throw new AppError("Link reset password ini sudah pernah digunakan", 400);
      }
      if (new Date(tok.expiresAt).getTime() < Date.now()) {
        throw new AppError(
          "Link reset password sudah kadaluarsa. Silakan minta link baru.",
          400
        );
      }
      const user = data.users.find((u) => u.id === tok.userId);
      if (!user || user.isActive === false) {
        throw new AppError("Akun tidak ditemukan atau sedang nonaktif", 400);
      }
      const now = new Date().toISOString();
      user.passwordHash = hashPassword(newPassword);
      user.passwordChangedAt = now;
      tok.usedAt = now;
      return stripPassword(user);
    });
  }

  async checkRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const existing = this.rateLimits.get(key);
    if (!existing || existing.resetAt <= now) {
      this.rateLimits.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSec: Math.ceil(windowMs / 1000) };
    }
    existing.count += 1;
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: existing.count <= maxAttempts, retryAfterSec };
  }

  async listUsers(storeId: number): Promise<User[]> {
    const data = await this.readData();
    return data.users
      .filter((u) => (u.storeId || 1) === storeId && u.role !== "superadmin")
      .map(stripPassword);
  }

  async createUser(storeId: number, input: CreateUserInput): Promise<User> {
    return this.withLock((data) => {
      const username = input.username.trim().toLowerCase();
      const email = (input.email ?? "").trim().toLowerCase();
      if (!username || username.length < 3) {
        throw new AppError("Username minimal 3 karakter", 400);
      }
      if (!input.name.trim()) {
        throw new AppError("Nama lengkap wajib diisi", 400);
      }
      if (!input.password || input.password.length < 4) {
        throw new AppError("Password minimal 4 karakter", 400);
      }
      if (data.users.some((u) => u.username.toLowerCase() === username)) {
        throw new AppError("Username sudah digunakan", 409);
      }
      if (email && data.users.some((u) => u.email && u.email.toLowerCase() === email)) {
        throw new AppError("Email sudah digunakan", 409);
      }
      const user: UserRecord = {
        id: ++data.counters.users,
        storeId,
        username,
        email,
        name: input.name.trim(),
        role: input.role,
        isActive: true,
        passwordHash: hashPassword(input.password),
        createdAt: new Date().toISOString(),
      };
      data.users.push(user);
      return stripPassword(user);
    });
  }

  async updateUser(
    storeId: number,
    id: number,
    input: UpdateUserInput,
    actorId: number
  ): Promise<User> {
    return this.withLock((data) => {
      const user = data.users.find(
        (u) => u.id === id && (u.storeId || 1) === storeId
      );
      if (!user) throw new AppError("Pengguna tidak ditemukan", 404);

      const isDeactivating = input.isActive === false && user.isActive !== false;
      if (isDeactivating && user.id === actorId) {
        throw new AppError("Tidak dapat menonaktifkan akun sendiri", 400);
      }

      if (
        (input.role && input.role !== "admin" && user.role === "admin") ||
        (isDeactivating && user.role === "admin")
      ) {
        const activeAdmins = data.users.filter(
          (u) =>
            (u.storeId || 1) === storeId &&
            u.role === "admin" &&
            u.isActive !== false
        ).length;
        if (activeAdmins <= 1) {
          throw new AppError("Minimal harus ada 1 akun Admin aktif", 400);
        }
        if (input.role && input.role !== "admin" && user.id === actorId) {
          throw new AppError("Tidak dapat menurunkan role akun sendiri", 400);
        }
      }

      if (input.email !== undefined) {
        const email = input.email.trim().toLowerCase();
        if (
          email &&
          data.users.some(
            (u) => u.id !== id && u.email && u.email.toLowerCase() === email
          )
        ) {
          throw new AppError("Email sudah digunakan akun lain", 409);
        }
        user.email = email;
      }

      let credentialsChanged = false;
      if (input.name !== undefined && input.name.trim()) {
        user.name = input.name.trim();
      }
      if (input.role !== undefined && input.role !== user.role) {
        user.role = input.role;
        credentialsChanged = true;
      }
      if (input.isActive !== undefined && input.isActive !== (user.isActive !== false)) {
        user.isActive = Boolean(input.isActive);
        if (!user.isActive) credentialsChanged = true;
      }
      if (input.password !== undefined && input.password.length > 0) {
        if (input.password.length < 4) {
          throw new AppError("Password minimal 4 karakter", 400);
        }
        user.passwordHash = hashPassword(input.password);
        credentialsChanged = true;
      }
      if (credentialsChanged) {
        user.passwordChangedAt = new Date().toISOString();
      }

      return stripPassword(user);
    });
  }

  async deleteUser(storeId: number, id: number, actorId: number): Promise<void> {
    return this.withLock((data) => {
      if (id === actorId) {
        throw new AppError("Tidak dapat menghapus akun yang sedang dipakai", 400);
      }
      const idx = data.users.findIndex(
        (u) => u.id === id && (u.storeId || 1) === storeId
      );
      if (idx === -1) throw new AppError("Pengguna tidak ditemukan", 404);
      if (data.users[idx].role === "superadmin") {
        throw new AppError("Akun Super Admin tidak dapat dihapus", 403);
      }
      if (data.users[idx].role === "admin") {
        const adminCount = data.users.filter(
          (u) => (u.storeId || 1) === storeId && u.role === "admin"
        ).length;
        if (adminCount <= 1) {
          throw new AppError("Minimal harus ada 1 akun Admin", 400);
        }
      }
      data.users.splice(idx, 1);
    });
  }

  private ensureCategories(data: LocalStoreData, storeId: number): CategoryItem[] {
    if (!data.categoriesByStore) {
      data.categoriesByStore = {};
    }
    if (
      !Array.isArray(data.categoriesByStore[storeId]) ||
      data.categoriesByStore[storeId].length === 0
    ) {
      data.categoriesByStore[storeId] = (
        storeId === 1 ? DEFAULT_CATEGORIES : STARTER_CATEGORIES
      ).map((c) => ({ ...c }));
    }
    return data.categoriesByStore[storeId];
  }

  async listCategories(storeId: number): Promise<CategoryItem[]> {
    const data = await this.readData();
    const categories = this.ensureCategories(data, storeId);
    return [...categories].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async createCategory(storeId: number, rawName: string): Promise<CategoryItem> {
    return this.withLock((data) => {
      const name = rawName.trim();
      if (!name || name.length < 2) {
        throw new AppError("Nama kategori minimal 2 karakter", 400);
      }
      if (name.length > 30) {
        throw new AppError("Nama kategori maksimal 30 karakter", 400);
      }
      const slug = slugifyCategory(name);
      if (!slug) {
        throw new AppError("Nama kategori harus mengandung huruf atau angka", 400);
      }
      const categories = this.ensureCategories(data, storeId);
      if (
        categories.some(
          (c) =>
            c.slug.toLowerCase() === slug ||
            c.name.toLowerCase() === name.toLowerCase()
        )
      ) {
        throw new AppError(`Kategori "${name}" sudah ada`, 409);
      }
      const maxOrder = categories.reduce(
        (max, c) => Math.max(max, c.sortOrder),
        0
      );
      const item: CategoryItem = {
        slug,
        name,
        sortOrder: maxOrder + 1,
      };
      categories.push(item);
      return { ...item };
    });
  }

  async deleteCategory(storeId: number, slug: string): Promise<void> {
    return this.withLock((data) => {
      const categories = this.ensureCategories(data, storeId);
      const idx = categories.findIndex((c) => c.slug === slug);
      if (idx === -1) {
        throw new AppError("Kategori tidak ditemukan", 404);
      }
      if (categories.length <= 1) {
        throw new AppError("Minimal harus ada 1 kategori aktif", 400);
      }
      const usedCount = data.menus.filter(
        (m) => (m.storeId || 1) === storeId && m.category === slug
      ).length;
      if (usedCount > 0) {
        throw new AppError(
          `Kategori masih dipakai oleh ${usedCount} menu. Ubah kategori menu tersebut terlebih dahulu.`,
          400
        );
      }
      categories.splice(idx, 1);
    });
  }

  async listMenus(
    storeId: number,
    includeInactive = false,
    includeArchived = false
  ): Promise<Menu[]> {
    const data = await this.readData();
    return data.menus
      .filter((m) => {
        if ((m.storeId || 1) !== storeId) return false;
        if (!includeArchived && m.isArchived) return false;
        if (!includeInactive && !m.isActive) return false;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  async createMenu(
    storeId: number,
    input: CreateMenuInput,
    actor: SessionUser
  ): Promise<Menu> {
    return this.withLock((data) => {
      const storeMenus = data.menus.filter((m) => (m.storeId || 1) === storeId);
      const name = input.name.trim();
      if (!name || name.length < 2) {
        throw new AppError("Nama menu minimal 2 karakter", 400);
      }
      if (name.length > 50) {
        throw new AppError("Nama menu maksimal 50 karakter", 400);
      }
      if (
        storeMenus.some(
          (m) => !m.isArchived && m.name.trim().toLowerCase() === name.toLowerCase()
        )
      ) {
        throw new AppError(`Menu "${name}" sudah ada`, 409);
      }
      if (input.price < 0 || !Number.isFinite(input.price)) {
        throw new AppError("Harga tidak valid", 400);
      }
      if (input.price > 9_999_999) {
        throw new AppError("Harga maksimal Rp 9.999.999 (7 digit)", 400);
      }
      const bundleItems = input.bundleItems ?? [];
      for (const bi of bundleItems) {
        const comp = storeMenus.find((m) => m.id === bi.menuId && !m.isArchived);
        if (!comp) {
          throw new AppError("Salah satu menu komponen paket tidak ditemukan", 400);
        }
        if ((comp.bundleItems ?? []).length > 0) {
          throw new AppError("Paket tidak boleh berisi paket lain", 400);
        }
      }
      const isBundle = bundleItems.length > 0;
      const trackStock = isBundle ? false : Boolean(input.trackStock);
      const initialStock = trackStock ? Math.max(0, Math.floor(input.stock ?? 0)) : 0;
      const now = new Date().toISOString();
      const menu: StoredMenu = {
        id: ++data.counters.menus,
        storeId,
        name,
        category: input.category,
        price: Math.round(input.price),
        costPrice: Math.max(0, Math.round(input.costPrice ?? 0)),
        variants: input.variants ?? [],
        trackStock,
        stock: initialStock,
        isActive: true,
        isArchived: false,
        platformPrices: input.platformPrices ?? {},
        bundleItems,
        sortOrder: input.sortOrder ?? storeMenus.length + 1,
        imageUrl: input.imageUrl ?? "",
        createdAt: now,
      };
      data.menus.push(menu);

      if (menu.trackStock && initialStock > 0) {
        data.stockLogs.push({
          id: ++data.counters.stockLogs,
          storeId,
          menuId: menu.id,
          menuName: menu.name,
          changeAmount: initialStock,
          stockAfter: initialStock,
          reason: "restock",
          note: "Stok awal menu baru",
          createdByName: actor.name,
          createdAt: now,
        });
      }

      return menu;
    });
  }

  async updateMenu(
    storeId: number,
    id: number,
    input: UpdateMenuInput
  ): Promise<Menu> {
    return this.withLock((data) => {
      const storeMenus = data.menus.filter((m) => (m.storeId || 1) === storeId);
      const menu = storeMenus.find((m) => m.id === id);
      if (!menu) throw new AppError("Menu tidak ditemukan", 404);

      if (input.name !== undefined) {
        const trimmed = input.name.trim();
        if (!trimmed || trimmed.length < 2) {
          throw new AppError("Nama menu minimal 2 karakter", 400);
        }
        if (trimmed.length > 50) {
          throw new AppError("Nama menu maksimal 50 karakter", 400);
        }
        if (
          storeMenus.some(
            (m) =>
              m.id !== id &&
              !m.isArchived &&
              m.name.trim().toLowerCase() === trimmed.toLowerCase()
          )
        ) {
          throw new AppError(`Menu "${trimmed}" sudah ada`, 409);
        }
        menu.name = trimmed;
      }
      if (input.category !== undefined) menu.category = input.category;
      if (input.price !== undefined) {
        if (input.price < 0 || !Number.isFinite(input.price)) {
          throw new AppError("Harga tidak valid", 400);
        }
        if (input.price > 9_999_999) {
          throw new AppError("Harga maksimal Rp 9.999.999 (7 digit)", 400);
        }
        menu.price = Math.round(input.price);
      }
      if (input.costPrice !== undefined) {
        menu.costPrice = Math.max(0, Math.round(input.costPrice));
      }
      if (input.variants !== undefined) {
        menu.variants = input.variants;
        if (input.variants.length > 0) {
          menu.price = Math.min(...input.variants.map((v) => v.price));
        }
      }
      if (input.bundleItems !== undefined) {
        for (const bi of input.bundleItems) {
          if (bi.menuId === id) {
            throw new AppError("Paket tidak boleh berisi dirinya sendiri", 400);
          }
          const comp = storeMenus.find((m) => m.id === bi.menuId);
          if (!comp) {
            throw new AppError("Salah satu menu komponen paket tidak ditemukan", 400);
          }
          if ((comp.bundleItems ?? []).length > 0) {
            throw new AppError("Paket tidak boleh berisi paket lain", 400);
          }
        }
        menu.bundleItems = input.bundleItems;
        if (input.bundleItems.length > 0) {
          menu.trackStock = false;
        }
      }
      if (input.trackStock !== undefined && (menu.bundleItems ?? []).length === 0) {
        menu.trackStock = Boolean(input.trackStock);
      }
      if (input.isArchived !== undefined) {
        menu.isArchived = Boolean(input.isArchived);
        if (menu.isArchived) {
          menu.isActive = false;
        }
      }
      if (input.isActive !== undefined && !menu.isArchived) {
        menu.isActive = Boolean(input.isActive);
      }
      if (input.sortOrder !== undefined) menu.sortOrder = input.sortOrder;
      if (input.imageUrl !== undefined) menu.imageUrl = input.imageUrl;
      if (input.platformPrices !== undefined) {
        menu.platformPrices = input.platformPrices;
      }

      return { ...menu };
    });
  }

  async deleteMenu(storeId: number, id: number): Promise<void> {
    return this.withLock((data) => {
      const menu = data.menus.find(
        (m) => m.id === id && (m.storeId || 1) === storeId
      );
      if (!menu) throw new AppError("Menu tidak ditemukan", 404);
      data.menus = data.menus.filter(
        (m) => !(m.id === id && (m.storeId || 1) === storeId)
      );
    });
  }

  async reorderMenus(storeId: number, orderedIds: number[]): Promise<void> {
    return this.withLock((data) => {
      if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        throw new AppError("Urutan menu tidak valid", 400);
      }
      const rank = new Map<number, number>();
      orderedIds.forEach((id, idx) => rank.set(Number(id), idx + 1));
      let fallback = orderedIds.length + 1;
      for (const menu of data.menus) {
        if ((menu.storeId || 1) !== storeId) continue;
        const nextOrder = rank.get(menu.id);
        menu.sortOrder = nextOrder !== undefined ? nextOrder : fallback++;
      }
    });
  }

  async adjustStock(
    storeId: number,
    input: AdjustStockInput,
    actor: SessionUser
  ): Promise<Menu> {
    const results = await this.adjustStockBatch(storeId, [input], actor);
    return results[0];
  }

  async adjustStockBatch(
    storeId: number,
    inputs: AdjustStockInput[],
    actor: SessionUser
  ): Promise<Menu[]> {
    return this.withLock((data) => {
      if (!inputs.length) throw new AppError("Daftar penyesuaian stok kosong", 400);

      for (const item of inputs) {
        const menu = data.menus.find(
          (m) => m.id === item.menuId && (m.storeId || 1) === storeId
        );
        if (!menu) throw new AppError("Menu tidak ditemukan", 404);
        if (!menu.trackStock) {
          throw new AppError(`Menu "${menu.name}" tidak menggunakan pelacakan stok`, 400);
        }
        const delta = Math.trunc(item.changeAmount);
        if (delta === 0) {
          throw new AppError("Jumlah perubahan stok tidak boleh 0", 400);
        }
        if (menu.stock + delta < 0) {
          throw new AppError(
            `Stok "${menu.name}" tidak cukup untuk dikurangi (sisa ${menu.stock})`,
            400
          );
        }
      }

      const now = new Date().toISOString();
      const updated: Menu[] = [];

      for (const item of inputs) {
        const menu = data.menus.find(
          (m) => m.id === item.menuId && (m.storeId || 1) === storeId
        )!;
        const delta = Math.trunc(item.changeAmount);
        menu.stock += delta;
        data.stockLogs.push({
          id: ++data.counters.stockLogs,
          storeId,
          menuId: menu.id,
          menuName: menu.name,
          changeAmount: delta,
          stockAfter: menu.stock,
          reason: item.reason,
          note: item.note?.trim() || (item.reason === "restock" ? "Tambah stok" : "Penyesuaian stok"),
          createdByName: actor.name,
          createdAt: now,
        });
        updated.push({ ...menu });
      }

      return updated;
    });
  }

  async setDailyOpeningStock(
    storeId: number,
    items: SetOpeningStockItem[],
    actor: SessionUser
  ): Promise<Menu[]> {
    return this.withLock((data) => {
      if (!items.length) {
        throw new AppError("Daftar stok awal kosong", 400);
      }
      for (const item of items) {
        const menu = data.menus.find(
          (m) => m.id === item.menuId && (m.storeId || 1) === storeId
        );
        if (!menu) throw new AppError("Menu tidak ditemukan", 404);
        if (!menu.trackStock) {
          throw new AppError(
            `Menu "${menu.name}" tidak menggunakan pelacakan stok`,
            400
          );
        }
      }

      const now = new Date().toISOString();
      const todayKey = getTodayWIB();
      const updated: Menu[] = [];

      for (const item of items) {
        const menu = data.menus.find(
          (m) => m.id === item.menuId && (m.storeId || 1) === storeId
        )!;
        const target = Math.max(0, Math.trunc(item.openingStock));
        const delta = target - menu.stock;
        menu.stock = target;
        menu.dailyOpeningStock = target;
        menu.dailyOpeningDate = todayKey;

        if (delta !== 0) {
          data.stockLogs.push({
            id: ++data.counters.stockLogs,
            storeId,
            menuId: menu.id,
            menuName: menu.name,
            changeAmount: delta,
            stockAfter: menu.stock,
            reason: delta > 0 ? "restock" : "adjustment",
            note: "Set stok awal hari ini",
            createdByName: actor.name,
            createdAt: now,
          });
        }
        updated.push({ ...menu });
      }

      return updated;
    });
  }

  async listStockLogs(storeId: number, limit = 50): Promise<StockLog[]> {
    const data = await this.readData();
    return data.stockLogs
      .filter((l) => (l.storeId || 1) === storeId)
      .sort((a, b) => b.id - a.id)
      .slice(0, limit);
  }

  async createOrder(
    storeId: number,
    input: CreateOrderInput,
    actor: SessionUser
  ): Promise<Order> {
    return this.withLock((data) => {
      if (!input.items || input.items.length === 0) {
        throw new AppError("Pesanan minimal harus memiliki 1 menu", 400);
      }

      const storeSettings = this.getStoreSettingsObj(data, storeId);
      const storeMenus = data.menus.filter((m) => (m.storeId || 1) === storeId);

      // Merge duplicate (menuId + variantName) while preserving per-item notes
      const merged = new Map<
        string,
        { menuId: number; variantName: string; qty: number; notes: string }
      >();
      for (const item of input.items) {
        const qty = Math.trunc(item.quantity);
        if (qty <= 0) throw new AppError("Jumlah item harus lebih dari 0", 400);
        const variantName = item.variantName?.trim() ?? "";
        const key = `${item.menuId}::${variantName.toLowerCase()}`;
        const existing = merged.get(key);
        const itemNote = item.notes?.trim() ?? "";
        if (existing) {
          existing.qty += qty;
          if (itemNote && !existing.notes.includes(itemNote)) {
            existing.notes = existing.notes
              ? `${existing.notes}, ${itemNote}`
              : itemNote;
          }
        } else {
          merged.set(key, {
            menuId: item.menuId,
            variantName,
            qty,
            notes: itemNote,
          });
        }
      }

      const shiftEnabled = storeSettings.enableShift !== false;
      const stockEnabled = storeSettings.enableStock !== false;
      const ojolEnabled = storeSettings.enableOjol !== false;

      const activeShift = shiftEnabled
        ? [...(data.shifts ?? [])]
            .reverse()
            .find((s) => (s.storeId || 1) === storeId && s.status === "open") ??
          null
        : null;
      if (shiftEnabled && !activeShift) {
        throw new AppError(
          "Kasir belum dibuka. Buka kasir terlebih dahulu sebelum mencatat pesanan.",
          400
        );
      }

      const channel = (input.channel || DIRECT_CHANNEL).trim();
      let channelName = DIRECT_CHANNEL_NAME;
      let commissionPct = 0;
      let markupPct = 0;
      let paymentMethod = input.paymentMethod;
      if (channel !== DIRECT_CHANNEL) {
        if (!ojolEnabled) {
          throw new AppError("Fitur order ojol sedang dinonaktifkan", 400);
        }
        const platform = resolvePlatform(
          {
            platforms: Array.isArray(storeSettings.platforms)
              ? storeSettings.platforms
              : DEFAULT_PLATFORMS,
          },
          channel
        );
        if (!platform) {
          throw new AppError("Platform order tidak dikenal", 400);
        }
        if (platform.isActive === false) {
          throw new AppError("Platform ojol ini sedang dinonaktifkan", 400);
        }
        channelName = platform.name;
        commissionPct = platform.commissionPct;
        markupPct = platform.markupPct ?? 0;
        paymentMethod = "platform";
        if (!(input.externalRef ?? "").trim()) {
          throw new AppError("Kode order ojol wajib diisi", 400);
        }
      } else if (paymentMethod === "platform") {
        throw new AppError("Pilih platform untuk order ojol", 400);
      }

      const resolvedItems: Array<{
        menu: Menu;
        displayName: string;
        qty: number;
        unitPrice: number;
        unitCostPrice: number;
        notes: string;
      }> = [];
      let totalAmount = 0;

      // Accumulate stock deductions (including bundle component expansion)
      const stockNeeds = new Map<number, { menu: Menu; qty: number; viaBundles: Set<string> }>();

      for (const { menuId, variantName, qty, notes: itemNotes } of merged.values()) {
        const menu = storeMenus.find(
          (m) => m.id === menuId && m.isActive && !m.isArchived
        );
        if (!menu) {
          throw new AppError("Salah satu menu tidak ditemukan atau nonaktif", 400);
        }
        const variants = menu.variants ?? [];
        let displayName = menu.name;
        let unitPrice: number;
        let unitCostPrice: number;
        if (variants.length > 0) {
          const matchedVariant = variants.find(
            (v) => v.name.toLowerCase() === variantName.toLowerCase()
          );
          if (!matchedVariant) {
            throw new AppError(`Pilih varian untuk ${menu.name}`, 400);
          }
          displayName = `${menu.name} (${matchedVariant.name})`;
          unitPrice = getMenuChannelPrice(menu, channel, markupPct, matchedVariant.price);
          unitCostPrice =
            typeof matchedVariant.costPrice === "number" && matchedVariant.costPrice > 0
              ? matchedVariant.costPrice
              : menu.costPrice ?? 0;
        } else {
          unitPrice = getMenuChannelPrice(menu, channel, markupPct);
          unitCostPrice = menu.costPrice ?? 0;
        }
        resolvedItems.push({
          menu,
          displayName,
          qty,
          unitPrice,
          unitCostPrice,
          notes: itemNotes,
        });
        totalAmount += unitPrice * qty;

        if (stockEnabled) {
          const bundleItems = menu.bundleItems ?? [];
          if (bundleItems.length > 0) {
            for (const bi of bundleItems) {
              const comp = storeMenus.find((m) => m.id === bi.menuId);
              if (comp && comp.trackStock) {
                const need = bi.quantity * qty;
                const entry = stockNeeds.get(comp.id) ?? {
                  menu: comp,
                  qty: 0,
                  viaBundles: new Set<string>(),
                };
                entry.qty += need;
                entry.viaBundles.add(menu.name);
                stockNeeds.set(comp.id, entry);
              }
            }
          } else if (menu.trackStock) {
            const entry = stockNeeds.get(menu.id) ?? {
              menu,
              qty: 0,
              viaBundles: new Set<string>(),
            };
            entry.qty += qty;
            stockNeeds.set(menu.id, entry);
          }
        }
      }

      for (const { menu: stockMenu, qty: needed } of stockNeeds.values()) {
        if (stockMenu.stock < needed) {
          throw new AppError(
            `Stok ${stockMenu.name} tidak mencukupi (butuh ${needed}, tersisa ${stockMenu.stock})`,
            400
          );
        }
      }

      const amountPaid =
        paymentMethod === "qris" || paymentMethod === "platform"
          ? totalAmount
          : Math.round(input.amountPaid);

      if (amountPaid < totalAmount) {
        throw new AppError("Uang yang dibayarkan kurang dari total pesanan", 400);
      }

      const now = new Date().toISOString();
      const dateKey = toWIBDateKey(now);
      const compactDate = dateKey.replace(/-/g, "").slice(2); // YYMMDD
      const todayCount = data.orders.filter(
        (o) => (o.storeId || 1) === storeId && toWIBDateKey(o.createdAt) === dateKey
      ).length;
      const orderNumber = `ORD-${compactDate}-${String(todayCount + 1).padStart(3, "0")}`;

      const orderId = ++data.counters.orders;
      const orderItems: OrderItem[] = resolvedItems.map(
        ({ menu, displayName, qty, unitPrice, unitCostPrice, notes: itemNotes }) => ({
          id: ++data.counters.orderItems,
          orderId,
          menuId: menu.id,
          menuName: displayName,
          category: menu.category,
          price: unitPrice,
          costPrice: unitCostPrice,
          quantity: qty,
          subtotal: unitPrice * qty,
          notes: itemNotes || undefined,
        })
      );

      // Deduct stock & log (including expanded bundle components)
      for (const { menu: stockMenu, qty: needed, viaBundles } of stockNeeds.values()) {
        stockMenu.stock -= needed;
        const bundleSuffix =
          viaBundles.size > 0 ? ` (via ${Array.from(viaBundles).join(", ")})` : "";
        data.stockLogs.push({
          id: ++data.counters.stockLogs,
          storeId,
          menuId: stockMenu.id,
          menuName: stockMenu.name,
          changeAmount: -needed,
          stockAfter: stockMenu.stock,
          reason: "sale",
          note: `Order ${orderNumber}${bundleSuffix}`,
          createdByName: actor.name,
          createdAt: now,
        });
      }

      const order: StoredOrder = {
        id: orderId,
        storeId,
        orderNumber,
        customerName: input.customerName?.trim() || "Pelanggan Umum",
        cashierId: actor.userId,
        cashierName: actor.name,
        totalAmount,
        paymentMethod,
        amountPaid,
        changeAmount: amountPaid - totalAmount,
        status: "completed",
        notes: input.notes?.trim() || "",
        channel,
        channelName,
        externalRef:
          channel === DIRECT_CHANNEL ? "" : (input.externalRef ?? "").trim(),
        commissionPct,
        shiftId: activeShift ? activeShift.id : null,
        cancelReason: null,
        cancelledByName: null,
        cancelledAt: null,
        createdAt: now,
        items: orderItems,
      };

      data.orders.push(order);
      return order;
    });
  }

  async listOrders(
    storeId: number,
    filters?: {
      dateFrom?: string;
      dateTo?: string;
      status?: OrderStatus | "all";
      limit?: number;
    }
  ): Promise<Order[]> {
    const data = await this.readData();
    let result = data.orders.filter((o) => (o.storeId || 1) === storeId);

    if (filters?.dateFrom && filters?.dateTo) {
      const { startIso, endIso } = getWIBDateRange(filters.dateFrom, filters.dateTo);
      const startMs = new Date(startIso).getTime();
      const endMs = new Date(endIso).getTime();
      result = result.filter((o) => {
        const t = new Date(o.createdAt).getTime();
        return t >= startMs && t <= endMs;
      });
    }

    if (filters?.status && filters.status !== "all") {
      result = result.filter((o) => o.status === filters.status);
    }

    result.sort((a, b) => b.id - a.id);

    if (filters?.limit) {
      result = result.slice(0, filters.limit);
    }

    return result;
  }

  async getOrderById(storeId: number, id: number): Promise<Order | null> {
    const data = await this.readData();
    return (
      data.orders.find((o) => o.id === id && (o.storeId || 1) === storeId) ??
      null
    );
  }

  async cancelOrder(
    storeId: number,
    id: number,
    reason: string,
    actor: SessionUser
  ): Promise<Order> {
    return this.withLock((data) => {
      const order = data.orders.find(
        (o) => o.id === id && (o.storeId || 1) === storeId
      );
      if (!order) throw new AppError("Pesanan tidak ditemukan", 404);
      if (order.status === "cancelled") {
        throw new AppError("Pesanan ini sudah dibatalkan sebelumnya", 400);
      }

      const now = new Date().toISOString();
      order.status = "cancelled";
      order.cancelReason = reason.trim() || "Dibatalkan oleh Admin";
      order.cancelledByName = actor.name;
      order.cancelledAt = now;

      const storeSettings = this.getStoreSettingsObj(data, storeId);
      const storeMenus = data.menus.filter((m) => (m.storeId || 1) === storeId);

      // Return stock for stock-tracked menus (and bundle components) when stock tracking is enabled
      if (storeSettings.enableStock !== false) {
        const stockReturns = new Map<number, { menu: Menu; qty: number }>();
        for (const item of order.items) {
          const menu = storeMenus.find((m) => m.id === item.menuId);
          if (!menu) continue;
          const bundleItems = menu.bundleItems ?? [];
          if (bundleItems.length > 0) {
            for (const bi of bundleItems) {
              const comp = storeMenus.find((m) => m.id === bi.menuId);
              if (comp && comp.trackStock) {
                const entry = stockReturns.get(comp.id) ?? { menu: comp, qty: 0 };
                entry.qty += bi.quantity * item.quantity;
                stockReturns.set(comp.id, entry);
              }
            }
          } else if (menu.trackStock) {
            const entry = stockReturns.get(menu.id) ?? { menu, qty: 0 };
            entry.qty += item.quantity;
            stockReturns.set(menu.id, entry);
          }
        }
        for (const { menu, qty } of stockReturns.values()) {
          menu.stock += qty;
          data.stockLogs.push({
            id: ++data.counters.stockLogs,
            storeId,
            menuId: menu.id,
            menuName: menu.name,
            changeAmount: qty,
            stockAfter: menu.stock,
            reason: "cancel",
            note: `Batal ${order.orderNumber}: ${order.cancelReason}`,
            createdByName: actor.name,
            createdAt: now,
          });
        }
      }

      return { ...order };
    });
  }

  async getSalesReport(
    storeId: number,
    dateFrom: string,
    dateTo: string
  ): Promise<SalesReport> {
    const data = await this.readData();
    const storeOrders = data.orders.filter((o) => (o.storeId || 1) === storeId);
    const storeMenus = data.menus.filter((m) => (m.storeId || 1) === storeId);
    const { startIso, endIso } = getWIBDateRange(dateFrom, dateTo);
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();

    const rangeOrders = storeOrders.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      return t >= startMs && t <= endMs;
    });

    const completed = rangeOrders.filter((o) => o.status === "completed");
    const cancelledOrders = rangeOrders.filter((o) => o.status === "cancelled").length;

    let totalRevenue = 0;
    let cashRevenue = 0;
    let qrisRevenue = 0;
    let cashOrders = 0;
    let qrisOrders = 0;
    let platformRevenue = 0;
    let platformOrders = 0;

    let totalCost = 0;
    const menuMap = new Map<number, MenuSalesSummary>();
    for (const m of storeMenus) {
      if (m.isActive) {
        menuMap.set(m.id, {
          menuId: m.id,
          menuName: m.name,
          category: m.category,
          trackStock: m.trackStock,
          currentStock: m.stock,
          quantitySold: 0,
          totalRevenue: 0,
          totalCost: 0,
          grossProfit: 0,
        });
      }
    }

    const dailyMap = new Map<string, { revenue: number; orders: number }>();

    for (const order of completed) {
      totalRevenue += order.totalAmount;
      if (order.paymentMethod === "cash") {
        cashRevenue += order.totalAmount;
        cashOrders += 1;
      } else if (order.paymentMethod === "platform") {
        platformRevenue += order.totalAmount;
        platformOrders += 1;
      } else {
        qrisRevenue += order.totalAmount;
        qrisOrders += 1;
      }

      const dayKey = toWIBDateKey(order.createdAt);
      const dayEntry = dailyMap.get(dayKey) ?? { revenue: 0, orders: 0 };
      dayEntry.revenue += order.totalAmount;
      dayEntry.orders += 1;
      dailyMap.set(dayKey, dayEntry);

      for (const item of order.items) {
        const itemCost = Math.max(0, item.costPrice ?? 0) * item.quantity;
        totalCost += itemCost;
        const existing = menuMap.get(item.menuId);
        if (existing) {
          existing.quantitySold += item.quantity;
          existing.totalRevenue += item.subtotal;
          existing.totalCost += itemCost;
          existing.grossProfit = existing.totalRevenue - existing.totalCost;
        } else {
          const menuRef = storeMenus.find((m) => m.id === item.menuId);
          menuMap.set(item.menuId, {
            menuId: item.menuId,
            menuName: menuRef?.name ?? item.menuName,
            category: item.category,
            trackStock: menuRef?.trackStock ?? false,
            currentStock: menuRef?.stock ?? 0,
            quantitySold: item.quantity,
            totalRevenue: item.subtotal,
            totalCost: itemCost,
            grossProfit: item.subtotal - itemCost,
          });
        }
      }
    }

    const catOrderMap = new Map(
      this.ensureCategories(data, storeId).map((c) => [c.slug, c.sortOrder])
    );
    const menuSales = Array.from(menuMap.values()).sort((a, b) => {
      const catDiff =
        (catOrderMap.get(a.category) ?? 999) -
        (catOrderMap.get(b.category) ?? 999);
      if (catDiff !== 0) return catDiff;
      return b.quantitySold - a.quantitySold || a.menuId - b.menuId;
    });

    const dailyBreakdown = Array.from(dailyMap.entries())
      .map(([date, val]) => ({ date, revenue: val.revenue, orders: val.orders }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const channelBreakdown = buildChannelBreakdown(completed);
    const totalCommission = channelBreakdown.reduce(
      (sum, c) => sum + c.commission,
      0
    );
    const netRevenue = totalRevenue - totalCommission;
    const grossProfit = netRevenue - totalCost;
    const grossMarginPct =
      netRevenue > 0
        ? Math.round((grossProfit / netRevenue) * 1000) / 10
        : null;
    const averageOrderValue =
      completed.length > 0 ? Math.round(totalRevenue / completed.length) : 0;

    // Busiest hour in WIB
    const hourBuckets = new Map<number, { orders: number; revenue: number }>();
    for (const order of completed) {
      const h = toWIBHour(order.createdAt);
      const cur = hourBuckets.get(h) ?? { orders: 0, revenue: 0 };
      cur.orders += 1;
      cur.revenue += order.totalAmount;
      hourBuckets.set(h, cur);
    }
    let busiestHour: BusiestHourSummary | null = null;
    for (const [hour, stats] of hourBuckets.entries()) {
      if (
        !busiestHour ||
        stats.orders > busiestHour.orders ||
        (stats.orders === busiestHour.orders && stats.revenue > busiestHour.revenue)
      ) {
        const startLabel = `${String(hour).padStart(2, "0")}:00`;
        const endLabel = `${String((hour + 1) % 24).padStart(2, "0")}:00`;
        busiestHour = {
          hour,
          label: `${startLabel}–${endLabel}`,
          orders: stats.orders,
          revenue: stats.revenue,
        };
      }
    }

    // Previous period comparison (same length immediately before dateFrom..dateTo)
    const { prevFrom, prevTo } = getPreviousPeriodRange(dateFrom, dateTo);
    const prevRange = getWIBDateRange(prevFrom, prevTo);
    const prevStartMs = new Date(prevRange.startIso).getTime();
    const prevEndMs = new Date(prevRange.endIso).getTime();
    const prevCompleted = storeOrders.filter((o) => {
      if (o.status !== "completed") return false;
      const t = new Date(o.createdAt).getTime();
      return t >= prevStartMs && t <= prevEndMs;
    });
    const prevTotalRevenue = prevCompleted.reduce((s, o) => s + o.totalAmount, 0);
    const prevTotalOrders = prevCompleted.length;
    const prevCommission = buildChannelBreakdown(prevCompleted).reduce(
      (s, c) => s + c.commission,
      0
    );
    const prevNetRevenue = prevTotalRevenue - prevCommission;
    const revenueChangePct =
      prevTotalRevenue > 0
        ? Math.round(((totalRevenue - prevTotalRevenue) / prevTotalRevenue) * 1000) / 10
        : null;
    const ordersChangePct =
      prevTotalOrders > 0
        ? Math.round(((completed.length - prevTotalOrders) / prevTotalOrders) * 1000) / 10
        : null;

    return {
      dateFrom,
      dateTo,
      totalRevenue,
      totalOrders: completed.length,
      cancelledOrders,
      averageOrderValue,
      busiestHour,
      previousPeriod: {
        dateFrom: prevFrom,
        dateTo: prevTo,
        totalRevenue: prevTotalRevenue,
        totalOrders: prevTotalOrders,
        netRevenue: prevNetRevenue,
        revenueChangePct,
        ordersChangePct,
      },
      cashRevenue,
      qrisRevenue,
      cashOrders,
      qrisOrders,
      platformRevenue,
      platformOrders,
      totalCommission,
      netRevenue,
      totalCost,
      grossProfit,
      grossMarginPct,
      channelBreakdown,
      menuSales,
      dailyBreakdown,
    };
  }

  async getSettings(storeId: number): Promise<StoreSettings> {
    const data = await this.readData();
    const st = this.getStoreSettingsObj(data, storeId);
    return {
      ...st,
      storeLogo: st.storeLogo ?? "",
      qrisImage: st.qrisImage ?? "",
      quickNotes: Array.isArray(st.quickNotes)
        ? st.quickNotes
        : [...DEFAULT_QUICK_NOTES],
      platforms: Array.isArray(st.platforms)
        ? st.platforms.map((p) => ({
            ...p,
            markupPct: typeof p.markupPct === "number" ? p.markupPct : 0,
            isActive: p.isActive !== false,
          }))
        : DEFAULT_PLATFORMS.map((p) => ({ ...p })),
      blindShiftClose: Boolean(st.blindShiftClose),
      enableShift: st.enableShift !== false,
      enableStock: st.enableStock !== false,
      enableOjol: st.enableOjol !== false,
      enableKitchenTicket: Boolean(st.enableKitchenTicket),
    };
  }

  async updateSettings(
    storeId: number,
    settings: Partial<StoreSettings>
  ): Promise<StoreSettings> {
    return this.withLock((data) => {
      if (
        settings.storeLogo !== undefined &&
        settings.storeLogo.length > 500_000
      ) {
        throw new AppError("Ukuran file logo terlalu besar (maks. 500KB)", 400);
      }
      const cur = this.getStoreSettingsObj(data, storeId);
      const next: StoreSettings = {
        storeName: settings.storeName?.trim() || cur.storeName,
        storeAddress:
          settings.storeAddress !== undefined
            ? settings.storeAddress.trim()
            : cur.storeAddress,
        storePhone:
          settings.storePhone !== undefined
            ? settings.storePhone.trim()
            : cur.storePhone,
        receiptFooter:
          settings.receiptFooter !== undefined
            ? settings.receiptFooter.trim()
            : cur.receiptFooter,
        storeLogo:
          settings.storeLogo !== undefined
            ? settings.storeLogo
            : cur.storeLogo ?? "",
        qrisImage:
          settings.qrisImage !== undefined
            ? settings.qrisImage
            : cur.qrisImage ?? "",
        quickNotes:
          settings.quickNotes !== undefined
            ? settings.quickNotes
            : Array.isArray(cur.quickNotes)
            ? cur.quickNotes
            : [...DEFAULT_QUICK_NOTES],
        platforms:
          settings.platforms !== undefined
            ? settings.platforms
            : Array.isArray(cur.platforms)
            ? cur.platforms
            : DEFAULT_PLATFORMS.map((p) => ({ ...p })),
        blindShiftClose:
          settings.blindShiftClose !== undefined
            ? Boolean(settings.blindShiftClose)
            : Boolean(cur.blindShiftClose),
        enableShift:
          settings.enableShift !== undefined
            ? Boolean(settings.enableShift)
            : cur.enableShift !== false,
        enableStock:
          settings.enableStock !== undefined
            ? Boolean(settings.enableStock)
            : cur.enableStock !== false,
        enableOjol:
          settings.enableOjol !== undefined
            ? Boolean(settings.enableOjol)
            : cur.enableOjol !== false,
        enableKitchenTicket:
          settings.enableKitchenTicket !== undefined
            ? Boolean(settings.enableKitchenTicket)
            : Boolean(cur.enableKitchenTicket),
      };
      data.settingsByStore = data.settingsByStore ?? {};
      data.settingsByStore[storeId] = next;
      if (storeId === 1) {
        data.settings = next;
      }
      if (settings.storeName?.trim()) {
        const store = (data.stores ?? []).find((s) => s.id === storeId);
        if (store) store.name = next.storeName;
      }
      return { ...next };
    });
  }

  private hydrateShift(data: LocalStoreData, s: StoredShift): Shift {
    const movements = (data.cashMovements ?? []).filter(
      (m) => m.shiftId === s.id
    );
    const adjustments = (data.shiftAdjustments ?? []).filter(
      (a) => a.shiftId === s.id
    );
    const shiftOrders = data.orders.filter((o) => o.shiftId === s.id);
    const summary = computeShiftSummary(s.openingCash, shiftOrders, movements);
    return {
      ...s,
      shiftNumber: s.shiftNumber ?? s.id,
      movements,
      adjustments,
      summary,
    };
  }

  async getActiveShift(storeId: number): Promise<Shift | null> {
    const data = await this.readData();
    const open = [...(data.shifts ?? [])]
      .reverse()
      .find((s) => (s.storeId || 1) === storeId && s.status === "open");
    return open ? this.hydrateShift(data, open) : null;
  }

  async getLastClosedShift(storeId: number): Promise<Shift | null> {
    const data = await this.readData();
    const closed = [...(data.shifts ?? [])]
      .reverse()
      .find((s) => (s.storeId || 1) === storeId && s.status === "closed");
    return closed ? this.hydrateShift(data, closed) : null;
  }

  async listShifts(storeId: number, limit = 50): Promise<Shift[]> {
    const data = await this.readData();
    return (data.shifts ?? [])
      .filter((s) => (s.storeId || 1) === storeId)
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map((s) => this.hydrateShift(data, s));
  }

  async openShift(
    storeId: number,
    input: OpenShiftInput,
    actor: SessionUser
  ): Promise<Shift> {
    return this.withLock((data) => {
      data.shifts = data.shifts ?? [];
      const existing = data.shifts.find(
        (s) => (s.storeId || 1) === storeId && s.status === "open"
      );
      if (existing) {
        throw new AppError(
          `Shift masih terbuka oleh ${existing.cashierName}. Tutup shift tersebut terlebih dahulu.`,
          409
        );
      }
      const nextId = (data.counters.shifts ?? 0) + 1;
      data.counters.shifts = nextId;
      const maxNum = data.shifts
        .filter((s) => (s.storeId || 1) === storeId)
        .reduce((max, s) => Math.max(max, s.shiftNumber ?? 0), 0);
      const shift: StoredShift = {
        id: nextId,
        storeId,
        shiftNumber: maxNum + 1,
        cashierId: actor.userId,
        cashierName: actor.name,
        openedAt: new Date().toISOString(),
        closedAt: null,
        closedById: null,
        closedByName: null,
        openingCash: Math.max(0, Math.round(input.openingCash)),
        expectedCash: null,
        actualCash: null,
        discrepancy: null,
        retainedCash: null,
        depositCash: null,
        notes: "",
        status: "open",
        forceClosed: false,
      };
      data.shifts.push(shift);
      return this.hydrateShift(data, shift);
    });
  }

  async addCashMovement(
    storeId: number,
    shiftId: number,
    input: CreateCashMovementInput,
    actor: SessionUser
  ): Promise<ShiftCashMovement> {
    return this.withLock((data) => {
      const shift = (data.shifts ?? []).find(
        (s) => s.id === shiftId && (s.storeId || 1) === storeId
      );
      if (!shift) throw new AppError("Shift tidak ditemukan", 404);
      if (shift.status !== "open") {
        throw new AppError("Shift sudah ditutup dan dikunci", 400);
      }
      data.cashMovements = data.cashMovements ?? [];
      const nextId = (data.counters.cashMovements ?? 0) + 1;
      data.counters.cashMovements = nextId;
      const movement: ShiftCashMovement = {
        id: nextId,
        shiftId,
        type: input.type,
        amount: Math.round(input.amount),
        reason: input.reason.trim(),
        note: (input.note ?? "").trim(),
        createdById: actor.userId,
        createdByName: actor.name,
        createdAt: new Date().toISOString(),
      };
      data.cashMovements.push(movement);
      return movement;
    });
  }

  async closeShift(
    storeId: number,
    shiftId: number,
    input: CloseShiftInput,
    actor: SessionUser
  ): Promise<Shift> {
    return this.withLock((data) => {
      const shift = (data.shifts ?? []).find(
        (s) => s.id === shiftId && (s.storeId || 1) === storeId
      );
      if (!shift) throw new AppError("Shift tidak ditemukan", 404);
      if (shift.status !== "open") {
        throw new AppError("Shift ini sudah ditutup sebelumnya", 400);
      }
      if (input.forceClose && actor.role !== "admin" && actor.role !== "superadmin") {
        throw new AppError("Hanya Admin yang dapat menutup paksa shift", 403);
      }

      const hydrated = this.hydrateShift(data, shift);
      const expectedCash = hydrated.summary.expectedCash;
      const actualCash = Math.max(0, Math.round(input.actualCash));
      const retainedCash = Math.max(0, Math.round(input.retainedCash));
      if (retainedCash > actualCash) {
        throw new AppError(
          "Modal besok tidak boleh melebihi uang fisik di laci",
          400
        );
      }
      const discrepancy = actualCash - expectedCash;
      const notes = (input.notes ?? "").trim();
      if ((discrepancy !== 0 || input.forceClose) && !notes) {
        throw new AppError(
          input.forceClose
            ? "Catatan wajib diisi saat menutup paksa shift"
            : "Catatan penyebab selisih wajib diisi jika kas fisik tidak pas",
          400
        );
      }

      shift.closedAt = new Date().toISOString();
      shift.closedById = actor.userId;
      shift.closedByName = actor.name;
      shift.expectedCash = expectedCash;
      shift.actualCash = actualCash;
      shift.discrepancy = discrepancy;
      shift.retainedCash = retainedCash;
      shift.depositCash = actualCash - retainedCash;
      shift.notes = notes;
      shift.status = "closed";
      shift.forceClosed = Boolean(input.forceClose);

      return this.hydrateShift(data, shift);
    });
  }

  async addShiftAdjustment(
    storeId: number,
    shiftId: number,
    input: CreateShiftAdjustmentInput,
    actor: SessionUser
  ): Promise<ShiftAdjustment> {
    return this.withLock((data) => {
      if (actor.role !== "admin" && actor.role !== "superadmin") {
        throw new AppError("Hanya Admin yang dapat membuat koreksi shift", 403);
      }
      const shift = (data.shifts ?? []).find(
        (s) => s.id === shiftId && (s.storeId || 1) === storeId
      );
      if (!shift) throw new AppError("Shift tidak ditemukan", 404);
      if (shift.status !== "closed") {
        throw new AppError(
          "Koreksi hanya dapat ditambahkan pada shift yang sudah ditutup",
          400
        );
      }
      data.shiftAdjustments = data.shiftAdjustments ?? [];
      const nextId = (data.counters.shiftAdjustments ?? 0) + 1;
      data.counters.shiftAdjustments = nextId;
      const adj: ShiftAdjustment = {
        id: nextId,
        shiftId,
        amountDelta: Math.round(input.amountDelta),
        reason: input.reason.trim(),
        createdById: actor.userId,
        createdByName: actor.name,
        createdAt: new Date().toISOString(),
      };
      data.shiftAdjustments.push(adj);
      return adj;
    });
  }

  async resetDemoData(): Promise<void> {
    // Only resets Store #1 (demo store)
    return this.withLock((data) => {
      const now = new Date().toISOString();
      const store1ShiftIds = new Set(
        (data.shifts ?? []).filter((s) => (s.storeId || 1) === 1).map((s) => s.id)
      );
      data.orders = data.orders.filter((o) => (o.storeId || 1) !== 1);
      data.stockLogs = data.stockLogs.filter((l) => (l.storeId || 1) !== 1);
      data.shifts = (data.shifts ?? []).filter((s) => (s.storeId || 1) !== 1);
      data.cashMovements = (data.cashMovements ?? []).filter(
        (m) => !store1ShiftIds.has(m.shiftId)
      );
      data.shiftAdjustments = (data.shiftAdjustments ?? []).filter(
        (a) => !store1ShiftIds.has(a.shiftId)
      );
      data.categoriesByStore = data.categoriesByStore ?? {};
      data.categoriesByStore[1] = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
      data.menus = data.menus.filter((m) => (m.storeId || 1) !== 1);
      for (const m of DEFAULT_MENUS) {
        data.menus.push({
          id: ++data.counters.menus,
          storeId: 1,
          name: m.name,
          category: m.category,
          price: m.price,
          trackStock: m.trackStock,
          stock: m.stock,
          isActive: true,
          isArchived: false,
          platformPrices: {},
          bundleItems: [],
          sortOrder: m.sortOrder,
          imageUrl: "",
          createdAt: now,
        });
      }
      const st1 = this.getStoreSettingsObj(data, 1);
      const resetSettings: StoreSettings = {
        ...st1,
        quickNotes: [...DEFAULT_QUICK_NOTES],
        platforms: DEFAULT_PLATFORMS.map((p) => ({ ...p })),
        enableShift: true,
        enableStock: true,
        enableOjol: true,
        enableKitchenTicket: false,
      };
      data.settingsByStore = data.settingsByStore ?? {};
      data.settingsByStore[1] = resetSettings;
      data.settings = resetSettings;

      // Preserve superadmin and all other stores' users
      data.users = data.users.filter(
        (u) => (u.storeId || 1) !== 1 || u.role === "superadmin"
      );
      data.users.push(
        {
          id: ++data.counters.users,
          storeId: 1,
          username: "admin",
          email: "",
          name: "Admin Utama",
          role: "admin",
          isActive: true,
          passwordHash: hashPassword("admin123"),
          createdAt: now,
        },
        {
          id: ++data.counters.users,
          storeId: 1,
          username: "kasir",
          email: "",
          name: "Kasir 1",
          role: "kasir",
          isActive: true,
          passwordHash: hashPassword("kasir123"),
          createdAt: now,
        }
      );
      this.rateLimits.clear();
    });
  }
}
