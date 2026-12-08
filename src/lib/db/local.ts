import fs from "fs/promises";
import path from "path";
import { hashPassword } from "../auth";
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
} from "./seed";

interface StoredShift {
  id: number;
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
    users: number;
    menus: number;
    orders: number;
    orderItems: number;
    stockLogs: number;
    shifts?: number;
    cashMovements?: number;
    shiftAdjustments?: number;
  };
  categories?: CategoryItem[];
  users: UserRecord[];
  menus: Menu[];
  orders: Order[];
  stockLogs: StockLog[];
  shifts?: StoredShift[];
  cashMovements?: ShiftCashMovement[];
  shiftAdjustments?: ShiftAdjustment[];
  settings: StoreSettings;
}

const DATA_DIR = path.join(process.cwd(), ".local-data");
const DATA_FILE = path.join(DATA_DIR, "db.json");

function stripPassword(user: UserRecord): User {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    isActive: user.isActive !== false,
    createdAt: user.createdAt,
  };
}

function buildInitialData(): LocalStoreData {
  const now = new Date().toISOString();
  const users: UserRecord[] = [
    {
      id: 1,
      username: "admin",
      name: "Admin Utama",
      role: "admin",
      isActive: true,
      passwordHash: hashPassword("admin123"),
      createdAt: now,
    },
    {
      id: 2,
      username: "kasir",
      name: "Kasir 1",
      role: "kasir",
      isActive: true,
      passwordHash: hashPassword("kasir123"),
      createdAt: now,
    },
  ];

  const menus: Menu[] = DEFAULT_MENUS.map((m, idx) => ({
    id: idx + 1,
    name: m.name,
    category: m.category,
    price: m.price,
    trackStock: m.trackStock,
    stock: m.stock,
    isActive: true,
    sortOrder: m.sortOrder,
    createdAt: now,
  }));

  const stockLogs: StockLog[] = menus
    .filter((m) => m.trackStock && m.stock > 0)
    .map((m, idx) => ({
      id: idx + 1,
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
      users: users.length,
      menus: menus.length,
      orders: 0,
      orderItems: 0,
      stockLogs: stockLogs.length,
    },
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    users,
    menus,
    orders: [],
    stockLogs,
    settings: { ...DEFAULT_STORE_SETTINGS },
  };
}

export class LocalJsonDatabase implements DatabaseAdapter {
  readonly adapterVersion = 17;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private rateLimits = new Map<string, { count: number; resetAt: number }>();

  private async readData(): Promise<LocalStoreData> {
    try {
      const raw = await fs.readFile(DATA_FILE, "utf8");
      const data = JSON.parse(raw) as LocalStoreData;
      for (const u of data.users) {
        if (u.isActive === undefined) u.isActive = true;
      }
      for (const m of data.menus) {
        if (m.isArchived === undefined) m.isArchived = false;
        if (!m.platformPrices) m.platformPrices = {};
        if (!Array.isArray(m.bundleItems)) m.bundleItems = [];
      }
      for (const o of data.orders) {
        o.channel = o.channel || DIRECT_CHANNEL;
        o.channelName =
          o.channelName ||
          (o.channel === DIRECT_CHANNEL ? DIRECT_CHANNEL_NAME : o.channel);
        o.externalRef = o.externalRef ?? "";
        o.commissionPct = o.commissionPct ?? 0;
        o.shiftId = o.shiftId ?? null;
      }
      data.shifts = Array.isArray(data.shifts) ? data.shifts : [];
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

  async findUserByUsername(username: string): Promise<UserRecord | null> {
    const data = await this.readData();
    const normalized = username.trim().toLowerCase();
    return data.users.find((u) => u.username.toLowerCase() === normalized) ?? null;
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    const data = await this.readData();
    return data.users.find((u) => u.id === id) ?? null;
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

  async listUsers(): Promise<User[]> {
    const data = await this.readData();
    return data.users.map(stripPassword);
  }

  async createUser(input: CreateUserInput): Promise<User> {
    return this.withLock((data) => {
      const username = input.username.trim().toLowerCase();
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
      const user: UserRecord = {
        id: ++data.counters.users,
        username,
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
    id: number,
    input: UpdateUserInput,
    actorId: number
  ): Promise<User> {
    return this.withLock((data) => {
      const user = data.users.find((u) => u.id === id);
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
          (u) => u.role === "admin" && u.isActive !== false
        ).length;
        if (activeAdmins <= 1) {
          throw new AppError("Minimal harus ada 1 akun Admin aktif", 400);
        }
        if (input.role && input.role !== "admin" && user.id === actorId) {
          throw new AppError("Tidak dapat menurunkan role akun sendiri", 400);
        }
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

  async deleteUser(id: number, actorId: number): Promise<void> {
    return this.withLock((data) => {
      if (id === actorId) {
        throw new AppError("Tidak dapat menghapus akun yang sedang dipakai", 400);
      }
      const idx = data.users.findIndex((u) => u.id === id);
      if (idx === -1) throw new AppError("Pengguna tidak ditemukan", 404);
      if (data.users[idx].role === "admin") {
        const adminCount = data.users.filter((u) => u.role === "admin").length;
        if (adminCount <= 1) {
          throw new AppError("Minimal harus ada 1 akun Admin", 400);
        }
      }
      data.users.splice(idx, 1);
    });
  }

  private ensureCategories(data: LocalStoreData): CategoryItem[] {
    if (!Array.isArray(data.categories) || data.categories.length === 0) {
      data.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
    }
    return data.categories;
  }

  async listCategories(): Promise<CategoryItem[]> {
    const data = await this.readData();
    const categories = this.ensureCategories(data);
    return [...categories].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async createCategory(rawName: string): Promise<CategoryItem> {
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
      const categories = this.ensureCategories(data);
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

  async deleteCategory(slug: string): Promise<void> {
    return this.withLock((data) => {
      const categories = this.ensureCategories(data);
      const idx = categories.findIndex((c) => c.slug === slug);
      if (idx === -1) {
        throw new AppError("Kategori tidak ditemukan", 404);
      }
      if (categories.length <= 1) {
        throw new AppError("Minimal harus ada 1 kategori aktif", 400);
      }
      const usedCount = data.menus.filter((m) => m.category === slug).length;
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
    includeInactive = false,
    includeArchived = false
  ): Promise<Menu[]> {
    const data = await this.readData();
    return data.menus
      .filter((m) => {
        if (!includeArchived && m.isArchived) return false;
        if (!includeInactive && !m.isActive) return false;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  async createMenu(input: CreateMenuInput, actor: SessionUser): Promise<Menu> {
    return this.withLock((data) => {
      const name = input.name.trim();
      if (!name || name.length < 2) {
        throw new AppError("Nama menu minimal 2 karakter", 400);
      }
      if (name.length > 50) {
        throw new AppError("Nama menu maksimal 50 karakter", 400);
      }
      if (
        data.menus.some(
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
        const comp = data.menus.find((m) => m.id === bi.menuId && !m.isArchived);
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
      const menu: Menu = {
        id: ++data.counters.menus,
        name,
        category: input.category,
        price: Math.round(input.price),
        trackStock,
        stock: initialStock,
        isActive: true,
        isArchived: false,
        platformPrices: input.platformPrices ?? {},
        bundleItems,
        sortOrder: input.sortOrder ?? data.menus.length + 1,
        imageUrl: input.imageUrl ?? "",
        createdAt: now,
      };
      data.menus.push(menu);

      if (menu.trackStock && initialStock > 0) {
        data.stockLogs.push({
          id: ++data.counters.stockLogs,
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

  async updateMenu(id: number, input: UpdateMenuInput): Promise<Menu> {
    return this.withLock((data) => {
      const menu = data.menus.find((m) => m.id === id);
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
          data.menus.some(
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
      if (input.bundleItems !== undefined) {
        for (const bi of input.bundleItems) {
          if (bi.menuId === id) {
            throw new AppError("Paket tidak boleh berisi dirinya sendiri", 400);
          }
          const comp = data.menus.find((m) => m.id === bi.menuId);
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

  async deleteMenu(id: number): Promise<void> {
    return this.withLock((data) => {
      const menu = data.menus.find((m) => m.id === id);
      if (!menu) throw new AppError("Menu tidak ditemukan", 404);
      data.menus = data.menus.filter((m) => m.id !== id);
    });
  }

  async reorderMenus(orderedIds: number[]): Promise<void> {
    return this.withLock((data) => {
      if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        throw new AppError("Urutan menu tidak valid", 400);
      }
      const rank = new Map<number, number>();
      orderedIds.forEach((id, idx) => rank.set(Number(id), idx + 1));
      let fallback = orderedIds.length + 1;
      for (const menu of data.menus) {
        const nextOrder = rank.get(menu.id);
        menu.sortOrder = nextOrder !== undefined ? nextOrder : fallback++;
      }
    });
  }

  async adjustStock(input: AdjustStockInput, actor: SessionUser): Promise<Menu> {
    const results = await this.adjustStockBatch([input], actor);
    return results[0];
  }

  async adjustStockBatch(
    inputs: AdjustStockInput[],
    actor: SessionUser
  ): Promise<Menu[]> {
    return this.withLock((data) => {
      if (!inputs.length) throw new AppError("Daftar penyesuaian stok kosong", 400);

      // Validate all first
      for (const item of inputs) {
        const menu = data.menus.find((m) => m.id === item.menuId);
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
        const menu = data.menus.find((m) => m.id === item.menuId)!;
        const delta = Math.trunc(item.changeAmount);
        menu.stock += delta;
        data.stockLogs.push({
          id: ++data.counters.stockLogs,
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
    items: SetOpeningStockItem[],
    actor: SessionUser
  ): Promise<Menu[]> {
    return this.withLock((data) => {
      if (!items.length) {
        throw new AppError("Daftar stok awal kosong", 400);
      }
      for (const item of items) {
        const menu = data.menus.find((m) => m.id === item.menuId);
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
        const menu = data.menus.find((m) => m.id === item.menuId)!;
        const target = Math.max(0, Math.trunc(item.openingStock));
        const delta = target - menu.stock;
        menu.stock = target;
        menu.dailyOpeningStock = target;
        menu.dailyOpeningDate = todayKey;

        if (delta !== 0) {
          data.stockLogs.push({
            id: ++data.counters.stockLogs,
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

  async listStockLogs(limit = 50): Promise<StockLog[]> {
    const data = await this.readData();
    return [...data.stockLogs]
      .sort((a, b) => b.id - a.id)
      .slice(0, limit);
  }

  async createOrder(input: CreateOrderInput, actor: SessionUser): Promise<Order> {
    return this.withLock((data) => {
      if (!input.items || input.items.length === 0) {
        throw new AppError("Pesanan minimal harus memiliki 1 menu", 400);
      }

      // Merge duplicate menuIds while preserving per-item notes
      const merged = new Map<number, { qty: number; notes: string }>();
      for (const item of input.items) {
        const qty = Math.trunc(item.quantity);
        if (qty <= 0) throw new AppError("Jumlah item harus lebih dari 0", 400);
        const existing = merged.get(item.menuId);
        const itemNote = item.notes?.trim() ?? "";
        if (existing) {
          existing.qty += qty;
          if (itemNote && !existing.notes.includes(itemNote)) {
            existing.notes = existing.notes
              ? `${existing.notes}, ${itemNote}`
              : itemNote;
          }
        } else {
          merged.set(item.menuId, { qty, notes: itemNote });
        }
      }

      const shiftEnabled = data.settings.enableShift !== false;
      const stockEnabled = data.settings.enableStock !== false;
      const ojolEnabled = data.settings.enableOjol !== false;

      const activeShift = shiftEnabled
        ? [...(data.shifts ?? [])].reverse().find((s) => s.status === "open") ?? null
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
            platforms: Array.isArray(data.settings.platforms)
              ? data.settings.platforms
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
        qty: number;
        unitPrice: number;
        notes: string;
      }> = [];
      let totalAmount = 0;

      // Accumulate stock deductions (including bundle component expansion)
      const stockNeeds = new Map<number, { menu: Menu; qty: number; viaBundles: Set<string> }>();

      for (const [menuId, { qty, notes: itemNotes }] of merged.entries()) {
        const menu = data.menus.find(
          (m) => m.id === menuId && m.isActive && !m.isArchived
        );
        if (!menu) {
          throw new AppError("Salah satu menu tidak ditemukan atau nonaktif", 400);
        }
        const unitPrice = getMenuChannelPrice(menu, channel, markupPct);
        resolvedItems.push({ menu, qty, unitPrice, notes: itemNotes });
        totalAmount += unitPrice * qty;

        if (stockEnabled) {
          const bundleItems = menu.bundleItems ?? [];
          if (bundleItems.length > 0) {
            for (const bi of bundleItems) {
              const comp = data.menus.find((m) => m.id === bi.menuId);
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
        (o) => toWIBDateKey(o.createdAt) === dateKey
      ).length;
      const orderNumber = `ORD-${compactDate}-${String(todayCount + 1).padStart(3, "0")}`;

      const orderId = ++data.counters.orders;
      const orderItems: OrderItem[] = resolvedItems.map(
        ({ menu, qty, unitPrice, notes: itemNotes }) => ({
          id: ++data.counters.orderItems,
          orderId,
          menuId: menu.id,
          menuName: menu.name,
          category: menu.category,
          price: unitPrice,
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

      const order: Order = {
        id: orderId,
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

  async listOrders(filters?: {
    dateFrom?: string;
    dateTo?: string;
    status?: OrderStatus | "all";
    limit?: number;
  }): Promise<Order[]> {
    const data = await this.readData();
    let result = [...data.orders];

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

  async getOrderById(id: number): Promise<Order | null> {
    const data = await this.readData();
    return data.orders.find((o) => o.id === id) ?? null;
  }

  async cancelOrder(
    id: number,
    reason: string,
    actor: SessionUser
  ): Promise<Order> {
    return this.withLock((data) => {
      const order = data.orders.find((o) => o.id === id);
      if (!order) throw new AppError("Pesanan tidak ditemukan", 404);
      if (order.status === "cancelled") {
        throw new AppError("Pesanan ini sudah dibatalkan sebelumnya", 400);
      }

      const now = new Date().toISOString();
      order.status = "cancelled";
      order.cancelReason = reason.trim() || "Dibatalkan oleh Admin";
      order.cancelledByName = actor.name;
      order.cancelledAt = now;

      // Return stock for stock-tracked menus (and bundle components) when stock tracking is enabled
      if (data.settings.enableStock !== false) {
        const stockReturns = new Map<number, { menu: Menu; qty: number }>();
        for (const item of order.items) {
          const menu = data.menus.find((m) => m.id === item.menuId);
          if (!menu) continue;
          const bundleItems = menu.bundleItems ?? [];
          if (bundleItems.length > 0) {
            for (const bi of bundleItems) {
              const comp = data.menus.find((m) => m.id === bi.menuId);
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

  async getSalesReport(dateFrom: string, dateTo: string): Promise<SalesReport> {
    const data = await this.readData();
    const { startIso, endIso } = getWIBDateRange(dateFrom, dateTo);
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();

    const rangeOrders = data.orders.filter((o) => {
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

    const menuMap = new Map<number, MenuSalesSummary>();
    for (const m of data.menus) {
      if (m.isActive) {
        menuMap.set(m.id, {
          menuId: m.id,
          menuName: m.name,
          category: m.category,
          trackStock: m.trackStock,
          currentStock: m.stock,
          quantitySold: 0,
          totalRevenue: 0,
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
        const existing = menuMap.get(item.menuId);
        if (existing) {
          existing.quantitySold += item.quantity;
          existing.totalRevenue += item.subtotal;
        } else {
          const menuRef = data.menus.find((m) => m.id === item.menuId);
          menuMap.set(item.menuId, {
            menuId: item.menuId,
            menuName: item.menuName,
            category: item.category,
            trackStock: menuRef?.trackStock ?? false,
            currentStock: menuRef?.stock ?? 0,
            quantitySold: item.quantity,
            totalRevenue: item.subtotal,
          });
        }
      }
    }

    const catOrderMap = new Map(
      this.ensureCategories(data).map((c) => [c.slug, c.sortOrder])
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
    const prevCompleted = data.orders.filter((o) => {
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
      channelBreakdown,
      menuSales,
      dailyBreakdown,
    };
  }

  async getSettings(): Promise<StoreSettings> {
    const data = await this.readData();
    return {
      ...data.settings,
      storeLogo: data.settings.storeLogo ?? "",
      qrisImage: data.settings.qrisImage ?? "",
      quickNotes: Array.isArray(data.settings.quickNotes)
        ? data.settings.quickNotes
        : [...DEFAULT_QUICK_NOTES],
      platforms: Array.isArray(data.settings.platforms)
        ? data.settings.platforms.map((p) => ({
            ...p,
            markupPct: typeof p.markupPct === "number" ? p.markupPct : 0,
            isActive: p.isActive !== false,
          }))
        : DEFAULT_PLATFORMS.map((p) => ({ ...p })),
      blindShiftClose: Boolean(data.settings.blindShiftClose),
      enableShift: data.settings.enableShift !== false,
      enableStock: data.settings.enableStock !== false,
      enableOjol: data.settings.enableOjol !== false,
      enableKitchenTicket: Boolean(data.settings.enableKitchenTicket),
    };
  }

  async updateSettings(settings: Partial<StoreSettings>): Promise<StoreSettings> {
    return this.withLock((data) => {
      if (
        settings.storeLogo !== undefined &&
        settings.storeLogo.length > 500_000
      ) {
        throw new AppError("Ukuran file logo terlalu besar (maks. 500KB)", 400);
      }
      data.settings = {
        storeName: settings.storeName?.trim() || data.settings.storeName,
        storeAddress:
          settings.storeAddress !== undefined
            ? settings.storeAddress.trim()
            : data.settings.storeAddress,
        storePhone:
          settings.storePhone !== undefined
            ? settings.storePhone.trim()
            : data.settings.storePhone,
        receiptFooter:
          settings.receiptFooter !== undefined
            ? settings.receiptFooter.trim()
            : data.settings.receiptFooter,
        storeLogo:
          settings.storeLogo !== undefined
            ? settings.storeLogo
            : data.settings.storeLogo ?? "",
        qrisImage:
          settings.qrisImage !== undefined
            ? settings.qrisImage
            : data.settings.qrisImage ?? "",
        quickNotes:
          settings.quickNotes !== undefined
            ? settings.quickNotes
            : Array.isArray(data.settings.quickNotes)
            ? data.settings.quickNotes
            : [...DEFAULT_QUICK_NOTES],
        platforms:
          settings.platforms !== undefined
            ? settings.platforms
            : Array.isArray(data.settings.platforms)
            ? data.settings.platforms
            : DEFAULT_PLATFORMS.map((p) => ({ ...p })),
        blindShiftClose:
          settings.blindShiftClose !== undefined
            ? Boolean(settings.blindShiftClose)
            : Boolean(data.settings.blindShiftClose),
        enableShift:
          settings.enableShift !== undefined
            ? Boolean(settings.enableShift)
            : data.settings.enableShift !== false,
        enableStock:
          settings.enableStock !== undefined
            ? Boolean(settings.enableStock)
            : data.settings.enableStock !== false,
        enableOjol:
          settings.enableOjol !== undefined
            ? Boolean(settings.enableOjol)
            : data.settings.enableOjol !== false,
        enableKitchenTicket:
          settings.enableKitchenTicket !== undefined
            ? Boolean(settings.enableKitchenTicket)
            : Boolean(data.settings.enableKitchenTicket),
      };
      return { ...data.settings };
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
      movements,
      adjustments,
      summary,
    };
  }

  async getActiveShift(): Promise<Shift | null> {
    const data = await this.readData();
    const open = [...(data.shifts ?? [])]
      .reverse()
      .find((s) => s.status === "open");
    return open ? this.hydrateShift(data, open) : null;
  }

  async getLastClosedShift(): Promise<Shift | null> {
    const data = await this.readData();
    const closed = [...(data.shifts ?? [])]
      .reverse()
      .find((s) => s.status === "closed");
    return closed ? this.hydrateShift(data, closed) : null;
  }

  async listShifts(limit = 50): Promise<Shift[]> {
    const data = await this.readData();
    return [...(data.shifts ?? [])]
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map((s) => this.hydrateShift(data, s));
  }

  async openShift(input: OpenShiftInput, actor: SessionUser): Promise<Shift> {
    return this.withLock((data) => {
      data.shifts = data.shifts ?? [];
      const existing = data.shifts.find((s) => s.status === "open");
      if (existing) {
        throw new AppError(
          `Shift masih terbuka oleh ${existing.cashierName}. Tutup shift tersebut terlebih dahulu.`,
          409
        );
      }
      const nextId = (data.counters.shifts ?? 0) + 1;
      data.counters.shifts = nextId;
      const shift: StoredShift = {
        id: nextId,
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
    shiftId: number,
    input: CreateCashMovementInput,
    actor: SessionUser
  ): Promise<ShiftCashMovement> {
    return this.withLock((data) => {
      const shift = (data.shifts ?? []).find((s) => s.id === shiftId);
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
    shiftId: number,
    input: CloseShiftInput,
    actor: SessionUser
  ): Promise<Shift> {
    return this.withLock((data) => {
      const shift = (data.shifts ?? []).find((s) => s.id === shiftId);
      if (!shift) throw new AppError("Shift tidak ditemukan", 404);
      if (shift.status !== "open") {
        throw new AppError("Shift ini sudah ditutup sebelumnya", 400);
      }
      if (input.forceClose && actor.role !== "admin") {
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
    shiftId: number,
    input: CreateShiftAdjustmentInput,
    actor: SessionUser
  ): Promise<ShiftAdjustment> {
    return this.withLock((data) => {
      if (actor.role !== "admin") {
        throw new AppError("Hanya Admin yang dapat membuat koreksi shift", 403);
      }
      const shift = (data.shifts ?? []).find((s) => s.id === shiftId);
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
    return this.withLock((data) => {
      const now = new Date().toISOString();
      data.orders = [];
      data.stockLogs = [];
      data.shifts = [];
      data.cashMovements = [];
      data.shiftAdjustments = [];
      data.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
      data.menus = DEFAULT_MENUS.map((m, idx) => ({
        id: idx + 1,
        name: m.name,
        category: m.category,
        price: m.price,
        trackStock: m.trackStock,
        stock: m.stock,
        isActive: true,
        sortOrder: m.sortOrder,
        imageUrl: "",
        createdAt: now,
      }));
      data.settings = {
        ...data.settings,
        quickNotes: [...DEFAULT_QUICK_NOTES],
        platforms: DEFAULT_PLATFORMS.map((p) => ({ ...p })),
        enableShift: true,
        enableStock: true,
        enableOjol: true,
      };
      data.users = [
        {
          id: 1,
          username: "admin",
          name: "Admin Utama",
          role: "admin",
          isActive: true,
          passwordHash: hashPassword("admin123"),
          createdAt: now,
        },
        {
          id: 2,
          username: "kasir",
          name: "Kasir 1",
          role: "kasir",
          isActive: true,
          passwordHash: hashPassword("kasir123"),
          createdAt: now,
        },
      ];
      data.counters = {
        users: 2,
        menus: DEFAULT_MENUS.length,
        orders: 0,
        orderItems: 0,
        stockLogs: 0,
      };
      this.rateLimits.clear();
    });
  }
}
