import { Pool, type PoolClient } from "pg";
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
  CashMovementType,
  CategoryItem,
  CloseShiftInput,
  CreateCashMovementInput,
  CreateMenuInput,
  CreateOrderInput,
  CreateShiftAdjustmentInput,
  CreateUserInput,
  Menu,
  MenuBundleItem,
  MenuCategory,
  MenuSalesSummary,
  MenuVariant,
  OpenShiftInput,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PlatformConfig,
  PlatformSettings,
  RegisterStoreInput,
  SalesReport,
  SessionUser,
  SetOpeningStockItem,
  Shift,
  ShiftAdjustment,
  ShiftCashMovement,
  ShiftStatus,
  StockLog,
  StockLogReason,
  Store,
  StorePlan,
  StoreSettings,
  UpdateMenuInput,
  UpdateUserInput,
  User,
  UserRecord,
  UserRole,
} from "../types";
import { computeShiftSummary } from "../shifts";
import type { DatabaseAdapter, RateLimitResult } from "./interface";
import {
  buildChannelBreakdown,
  DEFAULT_PLATFORMS,
  DIRECT_CHANNEL,
  DIRECT_CHANNEL_NAME,
  getMenuChannelPrice,
} from "../channels";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_MENUS,
  DEFAULT_QUICK_NOTES,
  DEFAULT_STORE_SETTINGS,
  STARTER_CATEGORIES,
} from "./seed";

function isLocalPostgres(url: string): boolean {
  return url.includes("localhost") || url.includes("127.0.0.1");
}

function parseQuickNotes(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) {
    return [...DEFAULT_QUICK_NOTES];
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim());
    }
  } catch {
    // Fallback to default
  }
  return [...DEFAULT_QUICK_NOTES];
}

function parsePlatforms(raw: unknown): PlatformConfig[] {
  const fallback = DEFAULT_PLATFORMS.map((p) => ({ ...p }));
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    return parsed
      .filter(
        (p): p is PlatformConfig =>
          p &&
          typeof p.slug === "string" &&
          typeof p.name === "string" &&
          typeof p.commissionPct === "number"
      )
      .map((p) => ({
        slug: p.slug,
        name: p.name,
        commissionPct: p.commissionPct,
        markupPct: typeof p.markupPct === "number" ? p.markupPct : 0,
        isActive: p.isActive !== false,
      }));
  } catch {
    return fallback;
  }
}

function parsePlatformPrices(raw: unknown): Record<string, number> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) {
        out[k] = Math.round(n);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function parseBundleItems(raw: unknown): MenuBundleItem[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is MenuBundleItem =>
          x &&
          Number.isInteger(Number(x.menuId)) &&
          Number(x.menuId) > 0 &&
          Number.isInteger(Number(x.quantity)) &&
          Number(x.quantity) > 0
      )
      .map((x) => ({
        menuId: Number(x.menuId),
        quantity: Number(x.quantity),
      }));
  } catch {
    return [];
  }
}

function parseMenuVariants(raw: unknown): MenuVariant[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is { name: unknown; price: unknown; costPrice?: unknown } =>
          typeof x === "object" &&
          x !== null &&
          typeof x.name === "string" &&
          x.name.trim().length > 0 &&
          Number.isFinite(Number(x.price)) &&
          Number(x.price) >= 0
      )
      .map((x) => ({
        name: String(x.name).trim(),
        price: Math.round(Number(x.price)),
        costPrice:
          x.costPrice !== undefined && Number.isFinite(Number(x.costPrice))
            ? Math.max(0, Math.round(Number(x.costPrice)))
            : 0,
      }));
  } catch {
    return [];
  }
}

function mapMenuRow(row: Record<string, unknown>): Menu {
  return {
    id: Number(row.id),
    name: String(row.name),
    category: String(row.category) as MenuCategory,
    price: Number(row.price),
    costPrice: Number(row.cost_price || 0),
    variants: parseMenuVariants(row.variants),
    trackStock: Boolean(row.track_stock),
    stock: Number(row.stock),
    dailyOpeningStock: Number(row.daily_opening_stock || 0),
    dailyOpeningDate: row.daily_opening_date ? String(row.daily_opening_date) : "",
    isActive: Boolean(row.is_active),
    isArchived: Boolean(row.is_archived),
    platformPrices: parsePlatformPrices(row.platform_prices),
    bundleItems: parseBundleItems(row.bundle_items),
    sortOrder: Number(row.sort_order),
    imageUrl: row.image_url ? String(row.image_url) : "",
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function mapUserRow(row: Record<string, unknown>): User {
  return {
    id: Number(row.id),
    storeId: Number(row.store_id || 1),
    username: String(row.username),
    email: row.email ? String(row.email) : "",
    name: String(row.name),
    role: String(row.role) as UserRole,
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function mapStoreRow(row: Record<string, unknown>): Store {
  const rawPlan = String(row.plan || "lifetime");
  const plan: StorePlan =
    rawPlan === "trial" || rawPlan === "pro" || rawPlan === "lifetime"
      ? rawPlan
      : "lifetime";
  return {
    id: Number(row.id),
    name: String(row.name),
    slug: String(row.slug),
    plan,
    expiresAt: row.expires_at
      ? new Date(String(row.expires_at)).toISOString()
      : null,
    suspendReason: row.suspend_reason ? String(row.suspend_reason) : "",
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
    isDemo: Boolean(row.is_demo),
    createdAt: new Date(String(row.created_at)).toISOString(),
    ownerId: row.owner_id != null ? Number(row.owner_id) : undefined,
    ownerName: row.owner_name ? String(row.owner_name) : undefined,
    ownerUsername: row.owner_username ? String(row.owner_username) : undefined,
    ownerEmail: row.owner_email ? String(row.owner_email) : undefined,
    usersCount: row.users_count !== undefined ? Number(row.users_count) : undefined,
    menusCount: row.menus_count !== undefined ? Number(row.menus_count) : undefined,
    ordersCount: row.orders_count !== undefined ? Number(row.orders_count) : undefined,
    totalRevenue: row.total_revenue !== undefined ? Number(row.total_revenue) : undefined,
    lastOrderAt: row.last_order_at
      ? new Date(String(row.last_order_at)).toISOString()
      : null,
  };
}

export class PostgresDatabase implements DatabaseAdapter {
  readonly adapterVersion = 24;
  private pool: Pool;
  private initPromise: Promise<void> | null = null;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      ssl: isLocalPostgres(connectionString)
        ? false
        : { rejectUnauthorized: false },
      max: 5,
    });
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.initializeSchema().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    await this.initPromise;
  }

  private async initializeSchema(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('admin', 'kasir')),
          password_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS categories (
          slug TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS menus (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          price INTEGER NOT NULL CHECK (price >= 0),
          track_stock BOOLEAN NOT NULL DEFAULT FALSE,
          stock INTEGER NOT NULL DEFAULT 0,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE menus DROP CONSTRAINT IF EXISTS menus_category_check;

        CREATE TABLE IF NOT EXISTS orders (
          id SERIAL PRIMARY KEY,
          order_number TEXT UNIQUE NOT NULL,
          customer_name TEXT NOT NULL DEFAULT 'Pelanggan Umum',
          cashier_id INTEGER NOT NULL,
          cashier_name TEXT NOT NULL,
          total_amount INTEGER NOT NULL,
          payment_method TEXT NOT NULL,
          amount_paid INTEGER NOT NULL,
          change_amount INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled')),
          notes TEXT NOT NULL DEFAULT '',
          cancel_reason TEXT,
          cancelled_by_name TEXT,
          cancelled_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS order_items (
          id SERIAL PRIMARY KEY,
          order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          menu_id INTEGER NOT NULL,
          menu_name TEXT NOT NULL,
          category TEXT NOT NULL,
          price INTEGER NOT NULL,
          quantity INTEGER NOT NULL,
          subtotal INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stock_logs (
          id SERIAL PRIMARY KEY,
          menu_id INTEGER NOT NULL,
          menu_name TEXT NOT NULL,
          change_amount INTEGER NOT NULL,
          stock_after INTEGER NOT NULL,
          reason TEXT NOT NULL CHECK (reason IN ('restock', 'sale', 'cancel', 'adjustment')),
          note TEXT NOT NULL DEFAULT '',
          created_by_name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS store_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          store_name TEXT NOT NULL,
          store_address TEXT NOT NULL DEFAULT '',
          store_phone TEXT NOT NULL DEFAULT '',
          receipt_footer TEXT NOT NULL DEFAULT '',
          store_logo TEXT NOT NULL DEFAULT ''
        );

        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS store_logo TEXT NOT NULL DEFAULT '';
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS qris_image TEXT NOT NULL DEFAULT '';
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS quick_notes TEXT NOT NULL DEFAULT '';
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS platforms TEXT NOT NULL DEFAULT '';
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS blind_shift_close BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS enable_shift BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS enable_stock BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS enable_ojol BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS enable_kitchen_ticket BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE order_items ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
        ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'direct';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS channel_name TEXT NOT NULL DEFAULT 'Langsung';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS external_ref TEXT NOT NULL DEFAULT '';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission_pct REAL NOT NULL DEFAULT 0;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS shift_id INTEGER;
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '';
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS daily_opening_stock INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS daily_opening_date TEXT NOT NULL DEFAULT '';
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS platform_prices TEXT NOT NULL DEFAULT '{}';
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS bundle_items TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS cost_price INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE menus ADD COLUMN IF NOT EXISTS variants TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE order_items ADD COLUMN IF NOT EXISTS cost_price INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

        CREATE TABLE IF NOT EXISTS shifts (
          id SERIAL PRIMARY KEY,
          cashier_id INTEGER NOT NULL,
          cashier_name TEXT NOT NULL,
          opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          closed_at TIMESTAMPTZ,
          closed_by_id INTEGER,
          closed_by_name TEXT,
          opening_cash INTEGER NOT NULL DEFAULT 0,
          expected_cash INTEGER,
          actual_cash INTEGER,
          discrepancy INTEGER,
          retained_cash INTEGER,
          deposit_cash INTEGER,
          notes TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
          force_closed BOOLEAN NOT NULL DEFAULT FALSE
        );

        CREATE TABLE IF NOT EXISTS shift_cash_movements (
          id SERIAL PRIMARY KEY,
          shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('out', 'in')),
          amount INTEGER NOT NULL CHECK (amount > 0),
          reason TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_by_id INTEGER NOT NULL,
          created_by_name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS shift_adjustments (
          id SERIAL PRIMARY KEY,
          shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
          amount_delta INTEGER NOT NULL,
          reason TEXT NOT NULL,
          created_by_id INTEGER NOT NULL,
          created_by_name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status);
        CREATE INDEX IF NOT EXISTS idx_orders_shift_id ON orders(shift_id);

        ALTER TABLE shifts ALTER COLUMN opening_cash TYPE BIGINT;
        ALTER TABLE shifts ALTER COLUMN expected_cash TYPE BIGINT;
        ALTER TABLE shifts ALTER COLUMN actual_cash TYPE BIGINT;
        ALTER TABLE shifts ALTER COLUMN discrepancy TYPE BIGINT;
        ALTER TABLE shifts ALTER COLUMN retained_cash TYPE BIGINT;
        ALTER TABLE shifts ALTER COLUMN deposit_cash TYPE BIGINT;
        ALTER TABLE shift_cash_movements ALTER COLUMN amount TYPE BIGINT;
        ALTER TABLE shift_adjustments ALTER COLUMN amount_delta TYPE BIGINT;

        CREATE TABLE IF NOT EXISTS rate_limits (
          key TEXT PRIMARY KEY,
          count INTEGER NOT NULL,
          reset_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TIMESTAMPTZ NOT NULL,
          used_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id);

        -- Multi-Tenant Stores & Isolation
        CREATE TABLE IF NOT EXISTS stores (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          is_demo BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        INSERT INTO stores (id, name, slug, is_active, is_demo)
        VALUES (1, 'Warung POS', 'warung-pos', TRUE, TRUE)
        ON CONFLICT (id) DO NOTHING;

        ALTER TABLE stores ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'lifetime';
        ALTER TABLE stores ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
        ALTER TABLE stores ADD COLUMN IF NOT EXISTS suspend_reason TEXT NOT NULL DEFAULT '';

        CREATE TABLE IF NOT EXISTS platform_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          support_wa TEXT NOT NULL DEFAULT ''
        );
        INSERT INTO platform_settings (id, support_wa)
        VALUES (1, '')
        ON CONFLICT (id) DO NOTHING;

        SELECT setval(
          pg_get_serial_sequence('stores', 'id'),
          GREATEST((SELECT COALESCE(MAX(id), 1) FROM stores), 1)
        );

        ALTER TABLE store_settings DROP CONSTRAINT IF EXISTS store_settings_id_check;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS store_id INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
        ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('superadmin', 'admin', 'kasir'));
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (LOWER(email)) WHERE email <> '';

        ALTER TABLE categories ADD COLUMN IF NOT EXISTS store_id INTEGER NOT NULL DEFAULT 1;
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_name = 'categories' AND constraint_type = 'PRIMARY KEY'
          ) AND (
            SELECT COUNT(*) FROM information_schema.key_column_usage
            WHERE table_name = 'categories'
              AND constraint_name = (
                SELECT constraint_name FROM information_schema.table_constraints
                WHERE table_name = 'categories' AND constraint_type = 'PRIMARY KEY'
                LIMIT 1
              )
          ) = 1 THEN
            ALTER TABLE categories DROP CONSTRAINT categories_pkey;
            ALTER TABLE categories ADD PRIMARY KEY (store_id, slug);
          END IF;
        END $$;

        ALTER TABLE menus ADD COLUMN IF NOT EXISTS store_id INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS store_id INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_number_key;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_store_order_number ON orders(store_id, order_number);
        ALTER TABLE stock_logs ADD COLUMN IF NOT EXISTS store_id INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE shifts ADD COLUMN IF NOT EXISTS store_id INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE shifts ADD COLUMN IF NOT EXISTS shift_number INTEGER;
        UPDATE shifts s
        SET shift_number = sub.rn
        FROM (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY store_id ORDER BY id ASC)::int AS rn
          FROM shifts
        ) sub
        WHERE s.id = sub.id AND s.shift_number IS NULL;

        CREATE INDEX IF NOT EXISTS idx_users_store_id ON users(store_id);
        CREATE INDEX IF NOT EXISTS idx_menus_store_id ON menus(store_id);
        CREATE INDEX IF NOT EXISTS idx_orders_store_id ON orders(store_id);
        CREATE INDEX IF NOT EXISTS idx_stock_logs_store_id ON stock_logs(store_id);
        CREATE INDEX IF NOT EXISTS idx_shifts_store_id ON shifts(store_id);

        CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
        CREATE INDEX IF NOT EXISTS idx_stock_logs_created_at ON stock_logs(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits(reset_at);
      `);

      // Seed default categories for Store #1 if empty
      const catCount = await client.query(
        "SELECT COUNT(*)::int AS count FROM categories WHERE store_id = 1"
      );
      if (Number(catCount.rows[0].count) === 0) {
        for (const c of DEFAULT_CATEGORIES) {
          await client.query(
            `INSERT INTO categories (store_id, slug, name, sort_order)
             VALUES (1, $1, $2, $3)
             ON CONFLICT (store_id, slug) DO NOTHING`,
            [c.slug, c.name, c.sortOrder]
          );
        }
      }

      // Seed default users for Store #1 if empty
      const userCount = await client.query(
        "SELECT COUNT(*)::int AS count FROM users WHERE store_id = 1 AND role <> 'superadmin'"
      );
      if (Number(userCount.rows[0].count) === 0) {
        await client.query(
          `INSERT INTO users (store_id, username, email, name, role, password_hash)
           VALUES (1, $1, '', $2, 'admin', $3), (1, $4, '', $5, 'kasir', $6)
           ON CONFLICT (username) DO NOTHING`,
          [
            "admin",
            "Admin Utama",
            hashPassword("admin123"),
            "kasir",
            "Kasir 1",
            hashPassword("kasir123"),
          ]
        );
      }

      // Seed Super Admin if none exists
      const saCount = await client.query(
        "SELECT COUNT(*)::int AS count FROM users WHERE role = 'superadmin'"
      );
      if (Number(saCount.rows[0].count) === 0) {
        const saUsername = (process.env.SUPERADMIN_USERNAME || "superadmin")
          .trim()
          .toLowerCase();
        const saPassword = process.env.SUPERADMIN_PASSWORD || "superadmin123";
        await client.query(
          `INSERT INTO users (store_id, username, email, name, role, password_hash, is_active)
           VALUES (1, $1, '', 'Super Admin', 'superadmin', $2, TRUE)
           ON CONFLICT (username) DO NOTHING`,
          [saUsername, hashPassword(saPassword)]
        );
      }

      // Seed default menus for Store #1 if empty
      const menuCount = await client.query(
        "SELECT COUNT(*)::int AS count FROM menus WHERE store_id = 1"
      );
      if (Number(menuCount.rows[0].count) === 0) {
        for (const m of DEFAULT_MENUS) {
          const inserted = await client.query(
            `INSERT INTO menus (store_id, name, category, price, track_stock, stock, sort_order)
             VALUES (1, $1, $2, $3, $4, $5, $6) RETURNING id`,
            [m.name, m.category, m.price, m.trackStock, m.stock, m.sortOrder]
          );
          if (m.trackStock && m.stock > 0) {
            await client.query(
              `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
               VALUES (1, $1, $2, $3, $4, 'restock', 'Stok awal sistem', 'Sistem')`,
              [inserted.rows[0].id, m.name, m.stock, m.stock]
            );
          }
        }
      }

      // Seed default settings if empty
      await client.query(
        `INSERT INTO store_settings (id, store_name, store_address, store_phone, receipt_footer)
         VALUES (1, $1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [
          DEFAULT_STORE_SETTINGS.storeName,
          DEFAULT_STORE_SETTINGS.storeAddress,
          DEFAULT_STORE_SETTINGS.storePhone,
          DEFAULT_STORE_SETTINGS.receiptFooter,
        ]
      );
    } finally {
      client.release();
    }
  }

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    await this.ensureInitialized();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async registerStore(
    input: RegisterStoreInput
  ): Promise<{ store: Store; user: User }> {
    return this.withTx(async (client) => {
      const username = input.username.trim().toLowerCase();
      const email = input.email.trim().toLowerCase();
      const storeName = input.storeName.trim();
      const ownerName = input.ownerName.trim();

      const dupUser = await client.query(
        "SELECT id, username, email FROM users WHERE LOWER(username) = LOWER($1) OR (email <> '' AND LOWER(email) = LOWER($2)) LIMIT 1",
        [username, email]
      );
      if (dupUser.rows.length > 0) {
        const row = dupUser.rows[0];
        if (String(row.username).toLowerCase() === username) {
          throw new AppError("Username sudah digunakan. Pilih username lain.", 409);
        }
        throw new AppError("Email sudah terdaftar. Silakan login atau pakai email lain.", 409);
      }

      const baseSlug = slugifyCategory(storeName) || "warung";
      let slug = baseSlug;
      const slugCheck = await client.query(
        "SELECT 1 FROM stores WHERE slug = $1 LIMIT 1",
        [slug]
      );
      if (slugCheck.rows.length > 0) {
        slug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;
      }

      const trialExpiresIso = new Date(
        Date.now() + 14 * 24 * 60 * 60 * 1000
      ).toISOString();
      const storeRes = await client.query(
        `INSERT INTO stores (name, slug, plan, expires_at, suspend_reason, is_active, is_demo)
         VALUES ($1, $2, 'trial', $3, '', TRUE, FALSE) RETURNING *`,
        [storeName, slug, trialExpiresIso]
      );
      const storeRow = storeRes.rows[0];
      const storeId = Number(storeRow.id);

      await client.query(
        `INSERT INTO store_settings (
           id, store_name, store_address, store_phone, receipt_footer,
           quick_notes, platforms, blind_shift_close,
           enable_shift, enable_stock, enable_ojol, enable_kitchen_ticket
         )
         VALUES ($1, $2, '', '', $3, $4, $5, FALSE, TRUE, TRUE, TRUE, FALSE)`,
        [
          storeId,
          storeName,
          DEFAULT_STORE_SETTINGS.receiptFooter,
          JSON.stringify(DEFAULT_QUICK_NOTES),
          JSON.stringify(DEFAULT_PLATFORMS),
        ]
      );

      const userRes = await client.query(
        `INSERT INTO users (store_id, username, email, name, role, password_hash, is_active)
         VALUES ($1, $2, $3, $4, 'admin', $5, TRUE) RETURNING *`,
        [storeId, username, email, ownerName, hashPassword(input.password)]
      );

      const cats = input.seedSampleMenus ? DEFAULT_CATEGORIES : STARTER_CATEGORIES;
      for (const c of cats) {
        await client.query(
          `INSERT INTO categories (store_id, slug, name, sort_order)
           VALUES ($1, $2, $3, $4)`,
          [storeId, c.slug, c.name, c.sortOrder]
        );
      }

      if (input.seedSampleMenus) {
        for (const m of DEFAULT_MENUS) {
          const inserted = await client.query(
            `INSERT INTO menus (store_id, name, category, price, track_stock, stock, sort_order)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
            [storeId, m.name, m.category, m.price, m.trackStock, m.stock, m.sortOrder]
          );
          if (m.trackStock && m.stock > 0) {
            await client.query(
              `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
               VALUES ($1, $2, $3, $4, $5, 'restock', 'Stok awal contoh', 'Sistem')`,
              [storeId, inserted.rows[0].id, m.name, m.stock, m.stock]
            );
          }
        }
      }

      return {
        store: mapStoreRow(storeRow),
        user: mapUserRow(userRes.rows[0]),
      };
    });
  }

  async listStores(): Promise<Store[]> {
    await this.ensureInitialized();
    const res = await this.pool.query(`
      SELECT
        s.*,
        (SELECT u.id FROM users u WHERE u.store_id = s.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_id,
        (SELECT u.name FROM users u WHERE u.store_id = s.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_name,
        (SELECT u.username FROM users u WHERE u.store_id = s.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_username,
        (SELECT u.email FROM users u WHERE u.store_id = s.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_email,
        (SELECT COUNT(*)::int FROM users u WHERE u.store_id = s.id AND u.role <> 'superadmin') AS users_count,
        (SELECT COUNT(*)::int FROM menus m WHERE m.store_id = s.id AND m.is_archived = FALSE) AS menus_count,
        (SELECT COUNT(*)::int FROM orders o WHERE o.store_id = s.id AND o.status = 'completed') AS orders_count,
        (SELECT COALESCE(SUM(o.total_amount), 0)::bigint FROM orders o WHERE o.store_id = s.id AND o.status = 'completed') AS total_revenue,
        (SELECT MAX(o.created_at) FROM orders o WHERE o.store_id = s.id) AS last_order_at
      FROM stores s
      ORDER BY s.id ASC
    `);
    return res.rows.map(mapStoreRow);
  }

  async getStoreById(storeId: number): Promise<Store | null> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM stores WHERE id = $1 LIMIT 1",
      [storeId]
    );
    if (res.rows.length === 0) return null;
    return mapStoreRow(res.rows[0]);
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
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT * FROM stores WHERE id = $1 FOR UPDATE",
        [storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Warung tidak ditemukan", 404);
      }
      const cur = found.rows[0];
      if (Number(cur.id) === 1 && input.isActive === false) {
        throw new AppError("Warung utama (#1) tidak dapat dinonaktifkan", 400);
      }
      const nextActive =
        input.isActive !== undefined ? Boolean(input.isActive) : Boolean(cur.is_active);
      const nextName = input.name?.trim() || String(cur.name);
      const nextPlan = input.plan ?? String(cur.plan || "lifetime");
      const nextExpiresAt =
        input.expiresAt !== undefined
          ? input.expiresAt
          : cur.expires_at
          ? new Date(String(cur.expires_at)).toISOString()
          : null;
      const nextSuspendReason =
        input.suspendReason !== undefined
          ? input.suspendReason.trim().slice(0, 200)
          : nextActive
          ? ""
          : String(cur.suspend_reason || "");

      const res = await client.query(
        `UPDATE stores
         SET is_active = $1, name = $2, plan = $3, expires_at = $4, suspend_reason = $5
         WHERE id = $6 RETURNING *`,
        [nextActive, nextName, nextPlan, nextExpiresAt, nextSuspendReason, storeId]
      );
      if (input.name?.trim()) {
        await client.query(
          "UPDATE store_settings SET store_name = $1 WHERE id = $2",
          [nextName, storeId]
        );
      }
      return mapStoreRow(res.rows[0]);
    });
  }

  async deleteStore(storeId: number): Promise<void> {
    if (storeId === 1) {
      throw new AppError("Warung utama (#1) tidak dapat dihapus", 400);
    }
    await this.withTx(async (client) => {
      const found = await client.query(
        "SELECT id FROM stores WHERE id = $1 FOR UPDATE",
        [storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Warung tidak ditemukan", 404);
      }
      await client.query("DELETE FROM shifts WHERE store_id = $1", [storeId]);
      await client.query("DELETE FROM orders WHERE store_id = $1", [storeId]);
      await client.query("DELETE FROM stock_logs WHERE store_id = $1", [storeId]);
      await client.query("DELETE FROM menus WHERE store_id = $1", [storeId]);
      await client.query("DELETE FROM categories WHERE store_id = $1", [storeId]);
      await client.query(
        "DELETE FROM users WHERE store_id = $1 AND role <> 'superadmin'",
        [storeId]
      );
      await client.query("DELETE FROM store_settings WHERE id = $1", [storeId]);
      await client.query("DELETE FROM stores WHERE id = $1", [storeId]);
    });
  }

  async resetStoreOwnerPassword(
    storeId: number,
    newPassword: string
  ): Promise<User> {
    if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
      throw new AppError("Password baru harus 4–128 karakter", 400);
    }
    return this.withTx(async (client) => {
      const ownerRes = await client.query(
        "SELECT * FROM users WHERE store_id = $1 AND role = 'admin' ORDER BY id ASC LIMIT 1 FOR UPDATE",
        [storeId]
      );
      if (ownerRes.rows.length === 0) {
        throw new AppError("Akun admin/pemilik warung tidak ditemukan", 404);
      }
      const ownerId = Number(ownerRes.rows[0].id);
      const updated = await client.query(
        "UPDATE users SET password_hash = $1, password_changed_at = NOW(), is_active = TRUE WHERE id = $2 RETURNING *",
        [hashPassword(newPassword), ownerId]
      );
      return mapUserRow(updated.rows[0]);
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
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT * FROM users WHERE id = $1 FOR UPDATE",
        [userId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Pengguna tidak ditemukan", 404);
      }
      const row = found.rows[0];
      if (!verifyPassword(currentPassword, String(row.password_hash))) {
        throw new AppError("Password saat ini tidak sesuai", 400);
      }
      const updated = await client.query(
        "UPDATE users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2 RETURNING *",
        [hashPassword(newPassword), userId]
      );
      return mapUserRow(updated.rows[0]);
    });
  }

  async getPlatformSettings(): Promise<PlatformSettings> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT support_wa FROM platform_settings WHERE id = 1 LIMIT 1"
    );
    const dbWa = res.rows[0]?.support_wa
      ? String(res.rows[0].support_wa).trim()
      : "";
    return {
      supportWa: dbWa || process.env.NEXT_PUBLIC_SUPPORT_WA?.trim() || "",
    };
  }

  async updatePlatformSettings(
    input: Partial<PlatformSettings>
  ): Promise<PlatformSettings> {
    await this.ensureInitialized();
    const cur = await this.getPlatformSettings();
    const nextSupportWa =
      input.supportWa !== undefined
        ? input.supportWa.trim().slice(0, 40)
        : cur.supportWa;
    await this.pool.query(
      `INSERT INTO platform_settings (id, support_wa)
       VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET support_wa = EXCLUDED.support_wa`,
      [nextSupportWa]
    );
    return { supportWa: nextSupportWa };
  }

  async findUserByUsername(identifier: string): Promise<UserRecord | null> {
    await this.ensureInitialized();
    const clean = identifier.trim();
    const res = await this.pool.query(
      "SELECT * FROM users WHERE LOWER(username) = LOWER($1) OR (email <> '' AND LOWER(email) = LOWER($1)) LIMIT 1",
      [clean]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      ...mapUserRow(row),
      passwordHash: String(row.password_hash),
      passwordChangedAt: row.password_changed_at
        ? new Date(String(row.password_changed_at)).toISOString()
        : null,
    };
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM users WHERE id = $1 LIMIT 1",
      [id]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      ...mapUserRow(row),
      passwordHash: String(row.password_hash),
      passwordChangedAt: row.password_changed_at
        ? new Date(String(row.password_changed_at)).toISOString()
        : null,
    };
  }

  async createPasswordResetToken(
    userId: number,
    tokenHash: string,
    expiresAtIso: string
  ): Promise<void> {
    await this.withTx(async (client) => {
      // Invalidate any previous unused tokens for this user
      await client.query(
        "UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL",
        [userId]
      );
      await client.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [userId, tokenHash, expiresAtIso]
      );
    });
  }

  async getPasswordResetTokenStatus(
    tokenHash: string
  ): Promise<"valid" | "used" | "expired" | "invalid"> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT used_at, expires_at FROM password_reset_tokens WHERE token_hash = $1 LIMIT 1",
      [tokenHash]
    );
    if (res.rows.length === 0) return "invalid";
    const tok = res.rows[0];
    if (tok.used_at) return "used";
    if (new Date(String(tok.expires_at)).getTime() < Date.now()) {
      return "expired";
    }
    return "valid";
  }

  async consumePasswordResetToken(
    tokenHash: string,
    newPassword: string
  ): Promise<User> {
    return this.withTx(async (client) => {
      const tokRes = await client.query(
        "SELECT * FROM password_reset_tokens WHERE token_hash = $1 FOR UPDATE",
        [tokenHash]
      );
      if (tokRes.rows.length === 0) {
        throw new AppError("Link reset password tidak valid atau sudah kadaluarsa", 400);
      }
      const tok = tokRes.rows[0];
      if (tok.used_at) {
        throw new AppError("Link reset password ini sudah pernah digunakan", 400);
      }
      if (new Date(String(tok.expires_at)).getTime() < Date.now()) {
        throw new AppError("Link reset password sudah kadaluarsa. Silakan minta link baru.", 400);
      }
      const userId = Number(tok.user_id);
      const userRes = await client.query(
        "SELECT * FROM users WHERE id = $1 FOR UPDATE",
        [userId]
      );
      if (userRes.rows.length === 0 || userRes.rows[0].is_active === false) {
        throw new AppError("Akun tidak ditemukan atau sedang nonaktif", 400);
      }
      const updated = await client.query(
        "UPDATE users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2 RETURNING *",
        [hashPassword(newPassword), userId]
      );
      await client.query(
        "UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1",
        [Number(tok.id)]
      );
      return mapUserRow(updated.rows[0]);
    });
  }

  async checkRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number
  ): Promise<RateLimitResult> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      `INSERT INTO rate_limits (key, count, reset_at)
       VALUES ($1, 1, NOW() + ($2::bigint * INTERVAL '1 millisecond'))
       ON CONFLICT (key) DO UPDATE SET
         count = CASE
           WHEN rate_limits.reset_at <= NOW() THEN 1
           ELSE rate_limits.count + 1
         END,
         reset_at = CASE
           WHEN rate_limits.reset_at <= NOW() THEN NOW() + ($2::bigint * INTERVAL '1 millisecond')
           ELSE rate_limits.reset_at
         END
       RETURNING count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (reset_at - NOW()))))::int AS retry_after`,
      [key, windowMs]
    );
    const row = res.rows[0];
    return {
      allowed: Number(row.count) <= maxAttempts,
      retryAfterSec: Number(row.retry_after),
    };
  }

  async listUsers(storeId: number): Promise<User[]> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM users WHERE store_id = $1 AND role <> 'superadmin' ORDER BY id ASC",
      [storeId]
    );
    return res.rows.map(mapUserRow);
  }

  async createUser(storeId: number, input: CreateUserInput): Promise<User> {
    await this.ensureInitialized();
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
    try {
      const res = await this.pool.query(
        `INSERT INTO users (store_id, username, email, name, role, password_hash)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [storeId, username, email, input.name.trim(), input.role, hashPassword(input.password)]
      );
      return mapUserRow(res.rows[0]);
    } catch (err: unknown) {
      const pgErr = err as { code?: string; constraint?: string };
      if (pgErr.code === "23505") {
        if (pgErr.constraint?.includes("email")) {
          throw new AppError("Email sudah digunakan", 409);
        }
        throw new AppError("Username sudah digunakan", 409);
      }
      throw err;
    }
  }

  async updateUser(
    storeId: number,
    id: number,
    input: UpdateUserInput,
    actorId: number
  ): Promise<User> {
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT * FROM users WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [id, storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Pengguna tidak ditemukan", 404);
      }
      const user = found.rows[0];
      const currentIsActive = user.is_active === undefined ? true : Boolean(user.is_active);
      const isDeactivating = input.isActive === false && currentIsActive;

      if (isDeactivating && id === actorId) {
        throw new AppError("Tidak dapat menonaktifkan akun sendiri", 400);
      }

      if (
        (input.role && input.role !== "admin" && user.role === "admin") ||
        (isDeactivating && user.role === "admin")
      ) {
        const admins = await client.query(
          "SELECT COUNT(*)::int AS count FROM users WHERE store_id = $1 AND role = 'admin' AND is_active = TRUE",
          [storeId]
        );
        if (Number(admins.rows[0].count) <= 1) {
          throw new AppError("Minimal harus ada 1 akun Admin aktif", 400);
        }
        if (input.role && input.role !== "admin" && id === actorId) {
          throw new AppError("Tidak dapat menurunkan role akun sendiri", 400);
        }
      }

      const nextName = input.name?.trim() || String(user.name);
      const nextEmail =
        input.email !== undefined
          ? input.email.trim().toLowerCase()
          : String(user.email || "");
      const nextRole = input.role ?? String(user.role);
      const nextIsActive =
        input.isActive !== undefined ? Boolean(input.isActive) : currentIsActive;
      let nextHash = String(user.password_hash);
      let credentialsChanged =
        nextRole !== String(user.role) || (!nextIsActive && currentIsActive);
      if (input.password && input.password.length > 0) {
        if (input.password.length < 4) {
          throw new AppError("Password minimal 4 karakter", 400);
        }
        nextHash = hashPassword(input.password);
        credentialsChanged = true;
      }

      try {
        const updated = await client.query(
          credentialsChanged
            ? `UPDATE users SET name = $1, email = $2, role = $3, password_hash = $4, is_active = $5, password_changed_at = NOW() WHERE id = $6 AND store_id = $7 RETURNING *`
            : `UPDATE users SET name = $1, email = $2, role = $3, password_hash = $4, is_active = $5 WHERE id = $6 AND store_id = $7 RETURNING *`,
          [nextName, nextEmail, nextRole, nextHash, nextIsActive, id, storeId]
        );
        return mapUserRow(updated.rows[0]);
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === "23505") {
          throw new AppError("Email sudah digunakan akun lain", 409);
        }
        throw err;
      }
    });
  }

  async deleteUser(storeId: number, id: number, actorId: number): Promise<void> {
    return this.withTx(async (client) => {
      if (id === actorId) {
        throw new AppError("Tidak dapat menghapus akun yang sedang dipakai", 400);
      }
      const found = await client.query(
        "SELECT * FROM users WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [id, storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Pengguna tidak ditemukan", 404);
      }
      if (found.rows[0].role === "superadmin") {
        throw new AppError("Akun Super Admin tidak dapat dihapus", 403);
      }
      if (found.rows[0].role === "admin") {
        const admins = await client.query(
          "SELECT COUNT(*)::int AS count FROM users WHERE store_id = $1 AND role = 'admin'",
          [storeId]
        );
        if (Number(admins.rows[0].count) <= 1) {
          throw new AppError("Minimal harus ada 1 akun Admin", 400);
        }
      }
      await client.query("DELETE FROM users WHERE id = $1 AND store_id = $2", [
        id,
        storeId,
      ]);
    });
  }

  async listCategories(storeId: number): Promise<CategoryItem[]> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT slug, name, sort_order FROM categories WHERE store_id = $1 ORDER BY sort_order ASC, slug ASC",
      [storeId]
    );
    return res.rows.map((r) => ({
      slug: String(r.slug),
      name: String(r.name),
      sortOrder: Number(r.sort_order),
    }));
  }

  async createCategory(storeId: number, rawName: string): Promise<CategoryItem> {
    await this.ensureInitialized();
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
    const existing = await this.pool.query(
      "SELECT 1 FROM categories WHERE store_id = $1 AND (LOWER(slug) = LOWER($2) OR LOWER(name) = LOWER($3)) LIMIT 1",
      [storeId, slug, name]
    );
    if (existing.rows.length > 0) {
      throw new AppError(`Kategori "${name}" sudah ada`, 409);
    }
    const maxRes = await this.pool.query(
      "SELECT COALESCE(MAX(sort_order), 0)::int AS max_order FROM categories WHERE store_id = $1",
      [storeId]
    );
    const sortOrder = Number(maxRes.rows[0].max_order) + 1;
    await this.pool.query(
      "INSERT INTO categories (store_id, slug, name, sort_order) VALUES ($1, $2, $3, $4)",
      [storeId, slug, name, sortOrder]
    );
    return { slug, name, sortOrder };
  }

  async deleteCategory(storeId: number, slug: string): Promise<void> {
    await this.ensureInitialized();
    const found = await this.pool.query(
      "SELECT slug FROM categories WHERE store_id = $1 AND slug = $2",
      [storeId, slug]
    );
    if (found.rows.length === 0) {
      throw new AppError("Kategori tidak ditemukan", 404);
    }
    const total = await this.pool.query(
      "SELECT COUNT(*)::int AS count FROM categories WHERE store_id = $1",
      [storeId]
    );
    if (Number(total.rows[0].count) <= 1) {
      throw new AppError("Minimal harus ada 1 kategori aktif", 400);
    }
    const used = await this.pool.query(
      "SELECT COUNT(*)::int AS count FROM menus WHERE store_id = $1 AND category = $2",
      [storeId, slug]
    );
    const usedCount = Number(used.rows[0].count);
    if (usedCount > 0) {
      throw new AppError(
        `Kategori masih dipakai oleh ${usedCount} menu. Ubah kategori menu tersebut terlebih dahulu.`,
        400
      );
    }
    await this.pool.query(
      "DELETE FROM categories WHERE store_id = $1 AND slug = $2",
      [storeId, slug]
    );
  }

  async listMenus(
    storeId: number,
    includeInactive = false,
    includeArchived = false
  ): Promise<Menu[]> {
    await this.ensureInitialized();
    const conditions: string[] = ["store_id = $1"];
    if (!includeArchived) conditions.push("is_archived = FALSE");
    if (!includeInactive) conditions.push("is_active = TRUE");
    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const res = await this.pool.query(
      `SELECT * FROM menus ${whereClause} ORDER BY sort_order ASC, id ASC`,
      [storeId]
    );
    return res.rows.map(mapMenuRow);
  }

  async createMenu(
    storeId: number,
    input: CreateMenuInput,
    actor: SessionUser
  ): Promise<Menu> {
    return this.withTx(async (client) => {
      const name = input.name.trim();
      if (!name || name.length < 2) {
        throw new AppError("Nama menu minimal 2 karakter", 400);
      }
      if (name.length > 50) {
        throw new AppError("Nama menu maksimal 50 karakter", 400);
      }
      const dup = await client.query(
        "SELECT id FROM menus WHERE store_id = $1 AND LOWER(TRIM(name)) = LOWER($2) AND is_archived = FALSE LIMIT 1",
        [storeId, name]
      );
      if (dup.rows.length > 0) {
        throw new AppError(`Menu "${name}" sudah ada`, 409);
      }
      if (input.price < 0 || !Number.isFinite(input.price)) {
        throw new AppError("Harga tidak valid", 400);
      }
      if (input.price > 9_999_999) {
        throw new AppError("Harga maksimal Rp 9.999.999 (7 digit)", 400);
      }
      const bundleItems = input.bundleItems ?? [];
      if (bundleItems.length > 0) {
        const compIds = bundleItems.map((b) => b.menuId);
        const compRes = await client.query(
          "SELECT id, bundle_items FROM menus WHERE store_id = $1 AND id = ANY($2::int[]) AND is_archived = FALSE",
          [storeId, compIds]
        );
        if (compRes.rows.length !== compIds.length) {
          throw new AppError("Salah satu menu komponen paket tidak ditemukan", 400);
        }
        for (const r of compRes.rows) {
          if (parseBundleItems(r.bundle_items).length > 0) {
            throw new AppError("Paket tidak boleh berisi paket lain", 400);
          }
        }
      }
      const isBundle = bundleItems.length > 0;
      const trackStock = isBundle ? false : Boolean(input.trackStock);
      const initialStock = trackStock
        ? Math.max(0, Math.floor(input.stock ?? 0))
        : 0;
      const countRes = await client.query(
        "SELECT COUNT(*)::int AS count FROM menus WHERE store_id = $1",
        [storeId]
      );
      const sortOrder = input.sortOrder ?? Number(countRes.rows[0].count) + 1;

      const res = await client.query(
        `INSERT INTO menus (store_id, name, category, price, cost_price, variants, track_stock, stock, sort_order, image_url, platform_prices, bundle_items)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
        [
          storeId,
          name,
          input.category,
          Math.round(input.price),
          Math.max(0, Math.round(input.costPrice ?? 0)),
          JSON.stringify(input.variants ?? []),
          trackStock,
          initialStock,
          sortOrder,
          input.imageUrl ?? "",
          JSON.stringify(input.platformPrices ?? {}),
          JSON.stringify(bundleItems),
        ]
      );
      const menu = mapMenuRow(res.rows[0]);

      if (menu.trackStock && initialStock > 0) {
        await client.query(
          `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
           VALUES ($1, $2, $3, $4, $5, 'restock', 'Stok awal menu baru', $6)`,
          [storeId, menu.id, menu.name, initialStock, initialStock, actor.name]
        );
      }

      return menu;
    });
  }

  async updateMenu(
    storeId: number,
    id: number,
    input: UpdateMenuInput
  ): Promise<Menu> {
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT * FROM menus WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [id, storeId]
      );
      if (found.rows.length === 0) throw new AppError("Menu tidak ditemukan", 404);
      const cur = mapMenuRow(found.rows[0]);

      const nextName =
        input.name !== undefined ? input.name.trim() : cur.name;
      if (!nextName || nextName.length < 2) {
        throw new AppError("Nama menu minimal 2 karakter", 400);
      }
      if (nextName.length > 50) {
        throw new AppError("Nama menu maksimal 50 karakter", 400);
      }
      if (input.name !== undefined) {
        const dup = await client.query(
          "SELECT id FROM menus WHERE store_id = $1 AND LOWER(TRIM(name)) = LOWER($2) AND id <> $3 AND is_archived = FALSE LIMIT 1",
          [storeId, nextName, id]
        );
        if (dup.rows.length > 0) {
          throw new AppError(`Menu "${nextName}" sudah ada`, 409);
        }
      }

      const nextPrice =
        input.price !== undefined ? Math.round(input.price) : cur.price;
      if (nextPrice < 0 || !Number.isFinite(nextPrice)) {
        throw new AppError("Harga tidak valid", 400);
      }
      if (nextPrice > 9_999_999) {
        throw new AppError("Harga maksimal Rp 9.999.999 (7 digit)", 400);
      }

      const nextBundleItems =
        input.bundleItems !== undefined
          ? input.bundleItems
          : cur.bundleItems ?? [];
      if (input.bundleItems !== undefined && nextBundleItems.length > 0) {
        for (const bi of nextBundleItems) {
          if (bi.menuId === id) {
            throw new AppError("Paket tidak boleh berisi dirinya sendiri", 400);
          }
        }
        const compIds = nextBundleItems.map((b) => b.menuId);
        const compRes = await client.query(
          "SELECT id, bundle_items FROM menus WHERE store_id = $1 AND id = ANY($2::int[])",
          [storeId, compIds]
        );
        if (compRes.rows.length !== compIds.length) {
          throw new AppError("Salah satu menu komponen paket tidak ditemukan", 400);
        }
        for (const r of compRes.rows) {
          if (parseBundleItems(r.bundle_items).length > 0) {
            throw new AppError("Paket tidak boleh berisi paket lain", 400);
          }
        }
      }

      const nextIsArchived =
        input.isArchived !== undefined
          ? Boolean(input.isArchived)
          : Boolean(cur.isArchived);
      const nextIsActive = nextIsArchived
        ? false
        : input.isActive !== undefined
        ? Boolean(input.isActive)
        : cur.isActive;
      const nextTrackStock =
        nextBundleItems.length > 0
          ? false
          : input.trackStock !== undefined
          ? Boolean(input.trackStock)
          : cur.trackStock;
      const nextPlatformPrices =
        input.platformPrices !== undefined
          ? input.platformPrices
          : cur.platformPrices ?? {};
      const nextCostPrice =
        input.costPrice !== undefined
          ? Math.max(0, Math.round(input.costPrice))
          : cur.costPrice ?? 0;
      const nextVariants =
        input.variants !== undefined ? input.variants : cur.variants ?? [];
      const effectiveNextPrice =
        nextVariants.length > 0
          ? Math.min(...nextVariants.map((v) => v.price))
          : nextPrice;

      const res = await client.query(
        `UPDATE menus
         SET name = $1, category = $2, price = $3, track_stock = $4, is_active = $5,
             sort_order = $6, image_url = $7, is_archived = $8, platform_prices = $9,
             bundle_items = $10, cost_price = $11, variants = $12
         WHERE id = $13 AND store_id = $14 RETURNING *`,
        [
          nextName,
          input.category ?? cur.category,
          effectiveNextPrice,
          nextTrackStock,
          nextIsActive,
          input.sortOrder ?? cur.sortOrder,
          input.imageUrl !== undefined ? input.imageUrl : cur.imageUrl ?? "",
          nextIsArchived,
          JSON.stringify(nextPlatformPrices),
          JSON.stringify(nextBundleItems),
          nextCostPrice,
          JSON.stringify(nextVariants),
          id,
          storeId,
        ]
      );
      return mapMenuRow(res.rows[0]);
    });
  }

  async deleteMenu(storeId: number, id: number): Promise<void> {
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT id FROM menus WHERE id = $1 AND store_id = $2",
        [id, storeId]
      );
      if (found.rows.length === 0) throw new AppError("Menu tidak ditemukan", 404);
      await client.query("DELETE FROM menus WHERE id = $1 AND store_id = $2", [
        id,
        storeId,
      ]);
    });
  }

  async reorderMenus(storeId: number, orderedIds: number[]): Promise<void> {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      throw new AppError("Urutan menu tidak valid", 400);
    }
    return this.withTx(async (client) => {
      for (let idx = 0; idx < orderedIds.length; idx++) {
        const id = Number(orderedIds[idx]);
        if (!Number.isInteger(id) || id <= 0) continue;
        await client.query(
          "UPDATE menus SET sort_order = $1 WHERE id = $2 AND store_id = $3",
          [idx + 1, id, storeId]
        );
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
    if (!inputs.length) throw new AppError("Daftar penyesuaian stok kosong", 400);
    return this.withTx(async (client) => {
      const updatedMenus: Menu[] = [];
      for (const item of inputs) {
        const res = await client.query(
          "SELECT * FROM menus WHERE id = $1 AND store_id = $2 FOR UPDATE",
          [item.menuId, storeId]
        );
        if (res.rows.length === 0) throw new AppError("Menu tidak ditemukan", 404);
        const menu = mapMenuRow(res.rows[0]);
        if (!menu.trackStock) {
          throw new AppError(`Menu "${menu.name}" tidak menggunakan pelacakan stok`, 400);
        }
        const delta = Math.trunc(item.changeAmount);
        if (delta === 0) {
          throw new AppError("Jumlah perubahan stok tidak boleh 0", 400);
        }
        const nextStock = menu.stock + delta;
        if (nextStock < 0) {
          throw new AppError(
            `Stok "${menu.name}" tidak cukup untuk dikurangi (sisa ${menu.stock})`,
            400
          );
        }

        const updated = await client.query(
          "UPDATE menus SET stock = $1 WHERE id = $2 AND store_id = $3 RETURNING *",
          [nextStock, menu.id, storeId]
        );
        await client.query(
          `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            storeId,
            menu.id,
            menu.name,
            delta,
            nextStock,
            item.reason,
            item.note?.trim() || (item.reason === "restock" ? "Tambah stok" : "Penyesuaian stok"),
            actor.name,
          ]
        );
        updatedMenus.push(mapMenuRow(updated.rows[0]));
      }
      return updatedMenus;
    });
  }

  async setDailyOpeningStock(
    storeId: number,
    items: SetOpeningStockItem[],
    actor: SessionUser
  ): Promise<Menu[]> {
    if (!items.length) {
      throw new AppError("Daftar stok awal kosong", 400);
    }
    const todayKey = getTodayWIB();
    return this.withTx(async (client) => {
      const updatedMenus: Menu[] = [];
      for (const item of items) {
        const res = await client.query(
          "SELECT * FROM menus WHERE id = $1 AND store_id = $2 FOR UPDATE",
          [item.menuId, storeId]
        );
        if (res.rows.length === 0) {
          throw new AppError("Menu tidak ditemukan", 404);
        }
        const menu = mapMenuRow(res.rows[0]);
        if (!menu.trackStock) {
          throw new AppError(
            `Menu "${menu.name}" tidak menggunakan pelacakan stok`,
            400
          );
        }
        const target = Math.max(0, Math.trunc(item.openingStock));
        const delta = target - menu.stock;
        const updated = await client.query(
          `UPDATE menus
           SET stock = $1, daily_opening_stock = $2, daily_opening_date = $3
           WHERE id = $4 AND store_id = $5 RETURNING *`,
          [target, target, todayKey, menu.id, storeId]
        );
        if (delta !== 0) {
          await client.query(
            `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              storeId,
              menu.id,
              menu.name,
              delta,
              target,
              delta > 0 ? "restock" : "adjustment",
              "Set stok awal hari ini",
              actor.name,
            ]
          );
        }
        updatedMenus.push(mapMenuRow(updated.rows[0]));
      }
      return updatedMenus;
    });
  }

  async listStockLogs(storeId: number, limit = 50): Promise<StockLog[]> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM stock_logs WHERE store_id = $1 ORDER BY id DESC LIMIT $2",
      [storeId, limit]
    );
    return res.rows.map((r) => ({
      id: Number(r.id),
      menuId: Number(r.menu_id),
      menuName: String(r.menu_name),
      changeAmount: Number(r.change_amount),
      stockAfter: Number(r.stock_after),
      reason: String(r.reason) as StockLogReason,
      note: String(r.note),
      createdByName: String(r.created_by_name),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async createOrder(
    storeId: number,
    input: CreateOrderInput,
    actor: SessionUser
  ): Promise<Order> {
    if (!input.items || input.items.length === 0) {
      throw new AppError("Pesanan minimal harus memiliki 1 menu", 400);
    }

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

    const currentSettings = await this.getSettings(storeId);
    const shiftEnabled = currentSettings.enableShift !== false;
    const stockEnabled = currentSettings.enableStock !== false;
    const ojolEnabled = currentSettings.enableOjol !== false;

    const channel = (input.channel || DIRECT_CHANNEL).trim();
    let channelName = DIRECT_CHANNEL_NAME;
    let commissionPct = 0;
    let markupPct = 0;
    let paymentMethod = input.paymentMethod;
    if (channel !== DIRECT_CHANNEL) {
      if (!ojolEnabled) {
        throw new AppError("Fitur order ojol sedang dinonaktifkan", 400);
      }
      const platform = currentSettings.platforms.find((p) => p.slug === channel);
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
    } else if (paymentMethod === "platform") {
      throw new AppError("Pilih platform untuk order ojol", 400);
    }
    const externalRef =
      channel === DIRECT_CHANNEL ? "" : (input.externalRef ?? "").trim();
    if (channel !== DIRECT_CHANNEL && !externalRef) {
      throw new AppError("Kode order ojol wajib diisi", 400);
    }

    return this.withTx(async (client) => {
      let activeShiftId: number | null = null;
      if (shiftEnabled) {
        const shiftRes = await client.query(
          "SELECT id FROM shifts WHERE store_id = $1 AND status = 'open' ORDER BY id DESC LIMIT 1",
          [storeId]
        );
        if (shiftRes.rows.length === 0) {
          throw new AppError(
            "Kasir belum dibuka. Buka kasir terlebih dahulu sebelum mencatat pesanan.",
            400
          );
        }
        activeShiftId = Number(shiftRes.rows[0].id);
      }

      const uniqueMenuIds = Array.from(
        new Set(Array.from(merged.values()).map((m) => m.menuId))
      ).sort((a, b) => a - b);
      const lockedMenus = new Map<number, Menu>();
      for (const menuId of uniqueMenuIds) {
        const res = await client.query(
          "SELECT * FROM menus WHERE id = $1 AND store_id = $2 AND is_active = TRUE AND is_archived = FALSE FOR UPDATE",
          [menuId, storeId]
        );
        if (res.rows.length === 0) {
          throw new AppError("Salah satu menu tidak ditemukan atau nonaktif", 400);
        }
        lockedMenus.set(menuId, mapMenuRow(res.rows[0]));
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

      // Track stock deductions across regular items & bundle components
      const componentNeeds = new Map<
        number,
        { qty: number; viaBundles: Set<string> }
      >();

      for (const { menuId, variantName, qty, notes: itemNotes } of merged.values()) {
        const menu = lockedMenus.get(menuId)!;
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
              const entry = componentNeeds.get(bi.menuId) ?? {
                qty: 0,
                viaBundles: new Set<string>(),
              };
              entry.qty += bi.quantity * qty;
              entry.viaBundles.add(menu.name);
              componentNeeds.set(bi.menuId, entry);
            }
          } else if (menu.trackStock) {
            const entry = componentNeeds.get(menu.id) ?? {
              qty: 0,
              viaBundles: new Set<string>(),
            };
            entry.qty += qty;
            componentNeeds.set(menu.id, entry);
          }
        }
      }

      // Lock & validate all stock-tracked menus that need deduction
      const stockMenusToDeduct: Array<{
        menu: Menu;
        qty: number;
        viaBundles: Set<string>;
      }> = [];
      const sortedNeedIds = Array.from(componentNeeds.keys()).sort((a, b) => a - b);
      for (const compId of sortedNeedIds) {
        const need = componentNeeds.get(compId)!;
        const compRes = await client.query(
          "SELECT * FROM menus WHERE id = $1 AND store_id = $2 FOR UPDATE",
          [compId, storeId]
        );
        if (compRes.rows.length === 0) continue;
        const compMenu = mapMenuRow(compRes.rows[0]);
        if (!compMenu.trackStock) continue;
        if (compMenu.stock < need.qty) {
          throw new AppError(
            `Stok ${compMenu.name} tidak mencukupi (butuh ${need.qty}, tersisa ${compMenu.stock})`,
            400
          );
        }
        stockMenusToDeduct.push({
          menu: compMenu,
          qty: need.qty,
          viaBundles: need.viaBundles,
        });
      }

      const amountPaid =
        paymentMethod === "qris" || paymentMethod === "platform"
          ? totalAmount
          : Math.round(input.amountPaid);

      if (amountPaid < totalAmount) {
        throw new AppError("Uang yang dibayarkan kurang dari total pesanan", 400);
      }

      const now = new Date();
      const dateKey = toWIBDateKey(now.toISOString());
      const compactDate = dateKey.replace(/-/g, "").slice(2);
      const { startIso, endIso } = getWIBDateRange(dateKey, dateKey);
      const countRes = await client.query(
        "SELECT COUNT(*)::int AS count FROM orders WHERE store_id = $1 AND created_at >= $2 AND created_at <= $3",
        [storeId, startIso, endIso]
      );
      const seq = Number(countRes.rows[0].count) + 1;
      const randomSuffix = Math.floor(Math.random() * 90 + 10);
      let orderNumber = `ORD-${compactDate}-${String(seq).padStart(3, "0")}`;

      // Ensure uniqueness per store under concurrency
      const dupCheck = await client.query(
        "SELECT 1 FROM orders WHERE store_id = $1 AND order_number = $2",
        [storeId, orderNumber]
      );
      if (dupCheck.rows.length > 0) {
        orderNumber = `ORD-${compactDate}-${String(seq).padStart(3, "0")}-${randomSuffix}`;
      }

      const orderRes = await client.query(
        `INSERT INTO orders (
           store_id, order_number, customer_name, cashier_id, cashier_name,
           total_amount, payment_method, amount_paid, change_amount, status, notes,
           channel, channel_name, external_ref, commission_pct, shift_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'completed', $10, $11, $12, $13, $14, $15)
         RETURNING *`,
        [
          storeId,
          orderNumber,
          input.customerName?.trim() || "Pelanggan Umum",
          actor.userId,
          actor.name,
          totalAmount,
          paymentMethod,
          amountPaid,
          amountPaid - totalAmount,
          input.notes?.trim() || "",
          channel,
          channelName,
          externalRef,
          commissionPct,
          activeShiftId,
        ]
      );
      const orderRow = orderRes.rows[0];
      const orderId = Number(orderRow.id);
      const items: OrderItem[] = [];

      for (const {
        menu,
        displayName,
        qty,
        unitPrice,
        unitCostPrice,
        notes: itemNotes,
      } of resolvedItems) {
        const subtotal = unitPrice * qty;
        const itemRes = await client.query(
          `INSERT INTO order_items (order_id, menu_id, menu_name, category, price, cost_price, quantity, subtotal, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            orderId,
            menu.id,
            displayName,
            menu.category,
            unitPrice,
            unitCostPrice,
            qty,
            subtotal,
            itemNotes,
          ]
        );
        const ir = itemRes.rows[0];
        items.push({
          id: Number(ir.id),
          orderId,
          menuId: Number(ir.menu_id),
          menuName: String(ir.menu_name),
          category: String(ir.category) as MenuCategory,
          price: Number(ir.price),
          costPrice: Number(ir.cost_price || 0),
          quantity: Number(ir.quantity),
          subtotal: Number(ir.subtotal),
          notes: ir.notes ? String(ir.notes) : undefined,
        });
      }

      for (const { menu: stockMenu, qty: needed, viaBundles } of stockMenusToDeduct) {
        const nextStock = stockMenu.stock - needed;
        await client.query(
          "UPDATE menus SET stock = $1 WHERE id = $2 AND store_id = $3",
          [nextStock, stockMenu.id, storeId]
        );
        const bundleSuffix =
          viaBundles.size > 0
            ? ` (via ${Array.from(viaBundles).join(", ")})`
            : "";
        await client.query(
          `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
           VALUES ($1, $2, $3, $4, $5, 'sale', $6, $7)`,
          [
            storeId,
            stockMenu.id,
            stockMenu.name,
            -needed,
            nextStock,
            `Order ${orderNumber}${bundleSuffix}`,
            actor.name,
          ]
        );
      }

      return this.mapOrderRow(orderRow, items);
    });
  }

  private mapOrderRow(row: Record<string, unknown>, items: OrderItem[]): Order {
    return {
      id: Number(row.id),
      orderNumber: String(row.order_number),
      customerName: String(row.customer_name),
      cashierId: Number(row.cashier_id),
      cashierName: String(row.cashier_name),
      totalAmount: Number(row.total_amount),
      paymentMethod: String(row.payment_method) as PaymentMethod,
      amountPaid: Number(row.amount_paid),
      changeAmount: Number(row.change_amount),
      status: String(row.status) as OrderStatus,
      notes: String(row.notes || ""),
      channel: row.channel ? String(row.channel) : DIRECT_CHANNEL,
      channelName: row.channel_name
        ? String(row.channel_name)
        : DIRECT_CHANNEL_NAME,
      externalRef: String(row.external_ref || ""),
      commissionPct: Number(row.commission_pct || 0),
      shiftId: row.shift_id != null ? Number(row.shift_id) : null,
      cancelReason: row.cancel_reason ? String(row.cancel_reason) : null,
      cancelledByName: row.cancelled_by_name ? String(row.cancelled_by_name) : null,
      cancelledAt: row.cancelled_at
        ? new Date(String(row.cancelled_at)).toISOString()
        : null,
      createdAt: new Date(String(row.created_at)).toISOString(),
      items,
    };
  }

  private async attachItems(rows: Record<string, unknown>[]): Promise<Order[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => Number(r.id));
    const itemsRes = await this.pool.query(
      "SELECT * FROM order_items WHERE order_id = ANY($1::int[]) ORDER BY id ASC",
      [ids]
    );
    const itemsByOrder = new Map<number, OrderItem[]>();
    for (const ir of itemsRes.rows) {
      const orderId = Number(ir.order_id);
      const list = itemsByOrder.get(orderId) ?? [];
      list.push({
        id: Number(ir.id),
        orderId,
        menuId: Number(ir.menu_id),
        menuName: String(ir.menu_name),
        category: String(ir.category) as MenuCategory,
        price: Number(ir.price),
        costPrice: Number(ir.cost_price || 0),
        quantity: Number(ir.quantity),
        subtotal: Number(ir.subtotal),
        notes: ir.notes ? String(ir.notes) : undefined,
      });
      itemsByOrder.set(orderId, list);
    }
    return rows.map((r) => this.mapOrderRow(r, itemsByOrder.get(Number(r.id)) ?? []));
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
    await this.ensureInitialized();
    const conditions: string[] = ["store_id = $1"];
    const params: unknown[] = [storeId];

    if (filters?.dateFrom && filters?.dateTo) {
      const { startIso, endIso } = getWIBDateRange(filters.dateFrom, filters.dateTo);
      params.push(startIso);
      conditions.push(`created_at >= $${params.length}`);
      params.push(endIso);
      conditions.push(`created_at <= $${params.length}`);
    }

    if (filters?.status && filters.status !== "all") {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }

    let sql = "SELECT * FROM orders WHERE " + conditions.join(" AND ");
    sql += " ORDER BY id DESC";

    if (filters?.limit) {
      params.push(filters.limit);
      sql += ` LIMIT $${params.length}`;
    }

    const res = await this.pool.query(sql, params);
    return this.attachItems(res.rows);
  }

  async getOrderById(storeId: number, id: number): Promise<Order | null> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM orders WHERE id = $1 AND store_id = $2",
      [id, storeId]
    );
    if (res.rows.length === 0) return null;
    const attached = await this.attachItems(res.rows);
    return attached[0] ?? null;
  }

  async cancelOrder(
    storeId: number,
    id: number,
    reason: string,
    actor: SessionUser
  ): Promise<Order> {
    return this.withTx(async (client) => {
      const orderRes = await client.query(
        "SELECT * FROM orders WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [id, storeId]
      );
      if (orderRes.rows.length === 0) {
        throw new AppError("Pesanan tidak ditemukan", 404);
      }
      const orderRow = orderRes.rows[0];
      if (orderRow.status === "cancelled") {
        throw new AppError("Pesanan ini sudah dibatalkan sebelumnya", 400);
      }

      const finalReason = reason.trim() || "Dibatalkan oleh Admin";
      const updatedOrder = await client.query(
        `UPDATE orders
         SET status = 'cancelled', cancel_reason = $1, cancelled_by_name = $2, cancelled_at = NOW()
         WHERE id = $3 AND store_id = $4 RETURNING *`,
        [finalReason, actor.name, id, storeId]
      );

      const settingsRes = await client.query(
        "SELECT enable_stock FROM store_settings WHERE id = $1",
        [storeId]
      );
      const stockEnabled =
        settingsRes.rows.length === 0 ||
        settingsRes.rows[0].enable_stock !== false;

      const itemsRes = await client.query(
        "SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC",
        [id]
      );
      const items: OrderItem[] = [];

      const stockReturns = new Map<number, number>();
      for (const ir of itemsRes.rows) {
        const item: OrderItem = {
          id: Number(ir.id),
          orderId: id,
          menuId: Number(ir.menu_id),
          menuName: String(ir.menu_name),
          category: String(ir.category) as MenuCategory,
          price: Number(ir.price),
          quantity: Number(ir.quantity),
          subtotal: Number(ir.subtotal),
        };
        items.push(item);

        if (stockEnabled) {
          const menuRes = await client.query(
            "SELECT id, track_stock, bundle_items FROM menus WHERE id = $1 AND store_id = $2",
            [item.menuId, storeId]
          );
          if (menuRes.rows.length > 0) {
            const bundleItems = parseBundleItems(menuRes.rows[0].bundle_items);
            if (bundleItems.length > 0) {
              for (const bi of bundleItems) {
                stockReturns.set(
                  bi.menuId,
                  (stockReturns.get(bi.menuId) ?? 0) + bi.quantity * item.quantity
                );
              }
            } else if (Boolean(menuRes.rows[0].track_stock)) {
              stockReturns.set(
                item.menuId,
                (stockReturns.get(item.menuId) ?? 0) + item.quantity
              );
            }
          }
        }
      }

      const sortedReturnIds = Array.from(stockReturns.keys()).sort((a, b) => a - b);
      for (const retMenuId of sortedReturnIds) {
        const addQty = stockReturns.get(retMenuId)!;
        const menuRes = await client.query(
          "SELECT * FROM menus WHERE id = $1 AND store_id = $2 FOR UPDATE",
          [retMenuId, storeId]
        );
        if (menuRes.rows.length > 0 && Boolean(menuRes.rows[0].track_stock)) {
          const nextStock = Number(menuRes.rows[0].stock) + addQty;
          await client.query(
            "UPDATE menus SET stock = $1 WHERE id = $2 AND store_id = $3",
            [nextStock, retMenuId, storeId]
          );
          await client.query(
            `INSERT INTO stock_logs (store_id, menu_id, menu_name, change_amount, stock_after, reason, note, created_by_name)
             VALUES ($1, $2, $3, $4, $5, 'cancel', $6, $7)`,
            [
              storeId,
              retMenuId,
              String(menuRes.rows[0].name),
              addQty,
              nextStock,
              `Batal ${orderRow.order_number}: ${finalReason}`,
              actor.name,
            ]
          );
        }
      }

      return this.mapOrderRow(updatedOrder.rows[0], items);
    });
  }

  async getSalesReport(
    storeId: number,
    dateFrom: string,
    dateTo: string
  ): Promise<SalesReport> {
    await this.ensureInitialized();
    const { prevFrom, prevTo } = getPreviousPeriodRange(dateFrom, dateTo);
    const [orders, prevOrders, menus, categories] = await Promise.all([
      this.listOrders(storeId, { dateFrom, dateTo }),
      this.listOrders(storeId, {
        dateFrom: prevFrom,
        dateTo: prevTo,
        status: "completed",
      }),
      this.listMenus(storeId, true),
      this.listCategories(storeId),
    ]);

    const completed = orders.filter((o) => o.status === "completed");
    const cancelledOrders = orders.filter((o) => o.status === "cancelled").length;

    let totalRevenue = 0;
    let cashRevenue = 0;
    let qrisRevenue = 0;
    let cashOrders = 0;
    let qrisOrders = 0;
    let platformRevenue = 0;
    let platformOrders = 0;

    let totalCost = 0;
    const menuMap = new Map<number, MenuSalesSummary>();
    for (const m of menus) {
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
          const menuRef = menus.find((m) => m.id === item.menuId);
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

    const catOrderMap = new Map(categories.map((c) => [c.slug, c.sortOrder]));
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

    const prevTotalRevenue = prevOrders.reduce((s, o) => s + o.totalAmount, 0);
    const prevTotalOrders = prevOrders.length;
    const prevCommission = buildChannelBreakdown(prevOrders).reduce(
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
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM store_settings WHERE id = $1",
      [storeId]
    );
    if (res.rows.length === 0) return { ...DEFAULT_STORE_SETTINGS };
    const r = res.rows[0];
    return {
      storeName: String(r.store_name),
      storeAddress: String(r.store_address),
      storePhone: String(r.store_phone),
      receiptFooter: String(r.receipt_footer),
      storeLogo: r.store_logo ? String(r.store_logo) : "",
      qrisImage: r.qris_image ? String(r.qris_image) : "",
      quickNotes: parseQuickNotes(r.quick_notes),
      platforms: parsePlatforms(r.platforms),
      blindShiftClose: Boolean(r.blind_shift_close),
      enableShift: r.enable_shift === undefined ? true : Boolean(r.enable_shift),
      enableStock: r.enable_stock === undefined ? true : Boolean(r.enable_stock),
      enableOjol: r.enable_ojol === undefined ? true : Boolean(r.enable_ojol),
      enableKitchenTicket: Boolean(r.enable_kitchen_ticket),
    };
  }

  async updateSettings(
    storeId: number,
    settings: Partial<StoreSettings>
  ): Promise<StoreSettings> {
    await this.ensureInitialized();
    if (
      settings.storeLogo !== undefined &&
      settings.storeLogo.length > 500_000
    ) {
      throw new AppError("Ukuran file logo terlalu besar (maks. 500KB)", 400);
    }
    const cur = await this.getSettings(storeId);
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
        settings.storeLogo !== undefined ? settings.storeLogo : cur.storeLogo,
      qrisImage:
        settings.qrisImage !== undefined ? settings.qrisImage : cur.qrisImage,
      quickNotes:
        settings.quickNotes !== undefined ? settings.quickNotes : cur.quickNotes,
      platforms:
        settings.platforms !== undefined ? settings.platforms : cur.platforms,
      blindShiftClose:
        settings.blindShiftClose !== undefined
          ? Boolean(settings.blindShiftClose)
          : cur.blindShiftClose,
      enableShift:
        settings.enableShift !== undefined
          ? Boolean(settings.enableShift)
          : cur.enableShift,
      enableStock:
        settings.enableStock !== undefined
          ? Boolean(settings.enableStock)
          : cur.enableStock,
      enableOjol:
        settings.enableOjol !== undefined
          ? Boolean(settings.enableOjol)
          : cur.enableOjol,
      enableKitchenTicket:
        settings.enableKitchenTicket !== undefined
          ? Boolean(settings.enableKitchenTicket)
          : cur.enableKitchenTicket,
    };

    await this.pool.query(
      `INSERT INTO store_settings (
         id, store_name, store_address, store_phone, receipt_footer,
         store_logo, qris_image, quick_notes, platforms,
         blind_shift_close, enable_shift, enable_stock, enable_ojol, enable_kitchen_ticket
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (id) DO UPDATE SET
         store_name = EXCLUDED.store_name,
         store_address = EXCLUDED.store_address,
         store_phone = EXCLUDED.store_phone,
         receipt_footer = EXCLUDED.receipt_footer,
         store_logo = EXCLUDED.store_logo,
         qris_image = EXCLUDED.qris_image,
         quick_notes = EXCLUDED.quick_notes,
         platforms = EXCLUDED.platforms,
         blind_shift_close = EXCLUDED.blind_shift_close,
         enable_shift = EXCLUDED.enable_shift,
         enable_stock = EXCLUDED.enable_stock,
         enable_ojol = EXCLUDED.enable_ojol,
         enable_kitchen_ticket = EXCLUDED.enable_kitchen_ticket`,
      [
        storeId,
        next.storeName,
        next.storeAddress,
        next.storePhone,
        next.receiptFooter,
        next.storeLogo,
        next.qrisImage,
        JSON.stringify(next.quickNotes),
        JSON.stringify(next.platforms),
        next.blindShiftClose,
        next.enableShift,
        next.enableStock,
        next.enableOjol,
        next.enableKitchenTicket,
      ]
    );
    if (settings.storeName?.trim()) {
      await this.pool.query("UPDATE stores SET name = $1 WHERE id = $2", [
        next.storeName,
        storeId,
      ]);
    }
    return next;
  }

  private async hydrateShifts(
    rows: Record<string, unknown>[],
    queryClient?: PoolClient
  ): Promise<Shift[]> {
    if (rows.length === 0) return [];
    const runner = queryClient ?? this.pool;
    const ids = rows.map((r) => Number(r.id));

    const [movRes, adjRes, ordRes] = await Promise.all([
      runner.query(
        "SELECT * FROM shift_cash_movements WHERE shift_id = ANY($1::int[]) ORDER BY id ASC",
        [ids]
      ),
      runner.query(
        "SELECT * FROM shift_adjustments WHERE shift_id = ANY($1::int[]) ORDER BY id ASC",
        [ids]
      ),
      runner.query(
        "SELECT shift_id, status, total_amount, payment_method, channel, channel_name FROM orders WHERE shift_id = ANY($1::int[])",
        [ids]
      ),
    ]);

    const movByShift = new Map<number, ShiftCashMovement[]>();
    for (const m of movRes.rows) {
      const sid = Number(m.shift_id);
      const list = movByShift.get(sid) ?? [];
      list.push({
        id: Number(m.id),
        shiftId: sid,
        type: String(m.type) as CashMovementType,
        amount: Number(m.amount),
        reason: String(m.reason),
        note: String(m.note || ""),
        createdById: Number(m.created_by_id),
        createdByName: String(m.created_by_name),
        createdAt: new Date(String(m.created_at)).toISOString(),
      });
      movByShift.set(sid, list);
    }

    const adjByShift = new Map<number, ShiftAdjustment[]>();
    for (const a of adjRes.rows) {
      const sid = Number(a.shift_id);
      const list = adjByShift.get(sid) ?? [];
      list.push({
        id: Number(a.id),
        shiftId: sid,
        amountDelta: Number(a.amount_delta),
        reason: String(a.reason),
        createdById: Number(a.created_by_id),
        createdByName: String(a.created_by_name),
        createdAt: new Date(String(a.created_at)).toISOString(),
      });
      adjByShift.set(sid, list);
    }

    const ordByShift = new Map<
      number,
      Array<{
        status: OrderStatus;
        totalAmount: number;
        paymentMethod: PaymentMethod;
        channel: string;
        channelName: string;
      }>
    >();
    for (const o of ordRes.rows) {
      const sid = Number(o.shift_id);
      const list = ordByShift.get(sid) ?? [];
      list.push({
        status: String(o.status) as OrderStatus,
        totalAmount: Number(o.total_amount),
        paymentMethod: String(o.payment_method) as PaymentMethod,
        channel: o.channel ? String(o.channel) : DIRECT_CHANNEL,
        channelName: o.channel_name
          ? String(o.channel_name)
          : DIRECT_CHANNEL_NAME,
      });
      ordByShift.set(sid, list);
    }

    return rows.map((r) => {
      const id = Number(r.id);
      const openingCash = Number(r.opening_cash);
      const movements = movByShift.get(id) ?? [];
      const adjustments = adjByShift.get(id) ?? [];
      const summary = computeShiftSummary(
        openingCash,
        ordByShift.get(id) ?? [],
        movements
      );
      return {
        id,
        shiftNumber: r.shift_number != null ? Number(r.shift_number) : id,
        cashierId: Number(r.cashier_id),
        cashierName: String(r.cashier_name),
        openedAt: new Date(String(r.opened_at)).toISOString(),
        closedAt: r.closed_at ? new Date(String(r.closed_at)).toISOString() : null,
        closedById: r.closed_by_id != null ? Number(r.closed_by_id) : null,
        closedByName: r.closed_by_name ? String(r.closed_by_name) : null,
        openingCash,
        expectedCash: r.expected_cash != null ? Number(r.expected_cash) : null,
        actualCash: r.actual_cash != null ? Number(r.actual_cash) : null,
        discrepancy: r.discrepancy != null ? Number(r.discrepancy) : null,
        retainedCash: r.retained_cash != null ? Number(r.retained_cash) : null,
        depositCash: r.deposit_cash != null ? Number(r.deposit_cash) : null,
        notes: String(r.notes || ""),
        status: String(r.status) as ShiftStatus,
        forceClosed: Boolean(r.force_closed),
        movements,
        adjustments,
        summary,
      };
    });
  }

  async getActiveShift(storeId: number): Promise<Shift | null> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM shifts WHERE store_id = $1 AND status = 'open' ORDER BY id DESC LIMIT 1",
      [storeId]
    );
    const list = await this.hydrateShifts(res.rows);
    return list[0] ?? null;
  }

  async getLastClosedShift(storeId: number): Promise<Shift | null> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM shifts WHERE store_id = $1 AND status = 'closed' ORDER BY id DESC LIMIT 1",
      [storeId]
    );
    const list = await this.hydrateShifts(res.rows);
    return list[0] ?? null;
  }

  async listShifts(storeId: number, limit = 50): Promise<Shift[]> {
    await this.ensureInitialized();
    const res = await this.pool.query(
      "SELECT * FROM shifts WHERE store_id = $1 ORDER BY id DESC LIMIT $2",
      [storeId, limit]
    );
    return this.hydrateShifts(res.rows);
  }

  async openShift(
    storeId: number,
    input: OpenShiftInput,
    actor: SessionUser
  ): Promise<Shift> {
    return this.withTx(async (client) => {
      const existing = await client.query(
        "SELECT id, cashier_name FROM shifts WHERE store_id = $1 AND status = 'open' FOR UPDATE",
        [storeId]
      );
      if (existing.rows.length > 0) {
        throw new AppError(
          `Shift masih terbuka oleh ${existing.rows[0].cashier_name}. Tutup shift tersebut terlebih dahulu.`,
          409
        );
      }
      const maxRes = await client.query(
        "SELECT COALESCE(MAX(shift_number), 0)::int AS max_num FROM shifts WHERE store_id = $1",
        [storeId]
      );
      const nextShiftNumber = Number(maxRes.rows[0].max_num) + 1;
      const res = await client.query(
        `INSERT INTO shifts (store_id, shift_number, cashier_id, cashier_name, opening_cash, status)
         VALUES ($1, $2, $3, $4, $5, 'open') RETURNING *`,
        [
          storeId,
          nextShiftNumber,
          actor.userId,
          actor.name,
          Math.max(0, Math.round(input.openingCash)),
        ]
      );
      const list = await this.hydrateShifts(res.rows, client);
      return list[0];
    });
  }

  async addCashMovement(
    storeId: number,
    shiftId: number,
    input: CreateCashMovementInput,
    actor: SessionUser
  ): Promise<ShiftCashMovement> {
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT id, status FROM shifts WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [shiftId, storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Shift tidak ditemukan", 404);
      }
      if (found.rows[0].status !== "open") {
        throw new AppError("Shift sudah ditutup dan dikunci", 400);
      }
      const res = await client.query(
        `INSERT INTO shift_cash_movements (shift_id, type, amount, reason, note, created_by_id, created_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          shiftId,
          input.type,
          Math.round(input.amount),
          input.reason.trim(),
          (input.note ?? "").trim(),
          actor.userId,
          actor.name,
        ]
      );
      const m = res.rows[0];
      return {
        id: Number(m.id),
        shiftId: Number(m.shift_id),
        type: String(m.type) as CashMovementType,
        amount: Number(m.amount),
        reason: String(m.reason),
        note: String(m.note || ""),
        createdById: Number(m.created_by_id),
        createdByName: String(m.created_by_name),
        createdAt: new Date(String(m.created_at)).toISOString(),
      };
    });
  }

  async closeShift(
    storeId: number,
    shiftId: number,
    input: CloseShiftInput,
    actor: SessionUser
  ): Promise<Shift> {
    return this.withTx(async (client) => {
      const found = await client.query(
        "SELECT * FROM shifts WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [shiftId, storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Shift tidak ditemukan", 404);
      }
      if (found.rows[0].status !== "open") {
        throw new AppError("Shift ini sudah ditutup sebelumnya", 400);
      }
      if (input.forceClose && actor.role !== "admin" && actor.role !== "superadmin") {
        throw new AppError("Hanya Admin yang dapat menutup paksa shift", 403);
      }

      const [hydrated] = await this.hydrateShifts(found.rows, client);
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

      const updated = await client.query(
        `UPDATE shifts
         SET closed_at = NOW(), closed_by_id = $1, closed_by_name = $2,
             expected_cash = $3, actual_cash = $4, discrepancy = $5,
             retained_cash = $6, deposit_cash = $7, notes = $8,
             status = 'closed', force_closed = $9
         WHERE id = $10 AND store_id = $11 RETURNING *`,
        [
          actor.userId,
          actor.name,
          expectedCash,
          actualCash,
          discrepancy,
          retainedCash,
          actualCash - retainedCash,
          notes,
          Boolean(input.forceClose),
          shiftId,
          storeId,
        ]
      );
      const list = await this.hydrateShifts(updated.rows, client);
      return list[0];
    });
  }

  async addShiftAdjustment(
    storeId: number,
    shiftId: number,
    input: CreateShiftAdjustmentInput,
    actor: SessionUser
  ): Promise<ShiftAdjustment> {
    return this.withTx(async (client) => {
      if (actor.role !== "admin" && actor.role !== "superadmin") {
        throw new AppError("Hanya Admin yang dapat membuat koreksi shift", 403);
      }
      const found = await client.query(
        "SELECT id, status FROM shifts WHERE id = $1 AND store_id = $2 FOR UPDATE",
        [shiftId, storeId]
      );
      if (found.rows.length === 0) {
        throw new AppError("Shift tidak ditemukan", 404);
      }
      if (found.rows[0].status !== "closed") {
        throw new AppError(
          "Koreksi hanya dapat ditambahkan pada shift yang sudah ditutup",
          400
        );
      }
      const res = await client.query(
        `INSERT INTO shift_adjustments (shift_id, amount_delta, reason, created_by_id, created_by_name)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [
          shiftId,
          Math.round(input.amountDelta),
          input.reason.trim(),
          actor.userId,
          actor.name,
        ]
      );
      const a = res.rows[0];
      return {
        id: Number(a.id),
        shiftId: Number(a.shift_id),
        amountDelta: Number(a.amount_delta),
        reason: String(a.reason),
        createdById: Number(a.created_by_id),
        createdByName: String(a.created_by_name),
        createdAt: new Date(String(a.created_at)).toISOString(),
      };
    });
  }

  async resetDemoData(): Promise<void> {
    // Only resets Store #1 (public demo store), never touches other registered stores or superadmin
    await this.withTx(async (client) => {
      await client.query("DELETE FROM shifts WHERE store_id = 1");
      await client.query("DELETE FROM orders WHERE store_id = 1");
      await client.query("DELETE FROM stock_logs WHERE store_id = 1");
      await client.query("DELETE FROM rate_limits");
      await client.query("DELETE FROM menus WHERE store_id = 1");
      await client.query("DELETE FROM categories WHERE store_id = 1");

      for (const c of DEFAULT_CATEGORIES) {
        await client.query(
          `INSERT INTO categories (store_id, slug, name, sort_order)
           VALUES (1, $1, $2, $3)`,
          [c.slug, c.name, c.sortOrder]
        );
      }

      for (const m of DEFAULT_MENUS) {
        await client.query(
          `INSERT INTO menus (store_id, name, category, price, track_stock, stock, is_active, sort_order)
           VALUES (1, $1, $2, $3, $4, $5, TRUE, $6)`,
          [m.name, m.category, m.price, m.trackStock, m.stock, m.sortOrder]
        );
      }

      await client.query(
        "DELETE FROM users WHERE store_id = 1 AND role <> 'superadmin' AND LOWER(username) NOT IN ('admin', 'kasir')"
      );
      await client.query(
        `INSERT INTO users (store_id, username, email, name, role, password_hash, is_active)
         VALUES (1, $1, '', $2, 'admin', $3, TRUE), (1, $4, '', $5, 'kasir', $6, TRUE)
         ON CONFLICT (username) DO UPDATE SET
           name = EXCLUDED.name,
           role = EXCLUDED.role,
           password_hash = EXCLUDED.password_hash,
           is_active = TRUE,
           password_changed_at = NULL`,
        [
          "admin",
          "Admin Utama",
          hashPassword("admin123"),
          "kasir",
          "Kasir 1",
          hashPassword("kasir123"),
        ]
      );
      await client.query(
        "UPDATE store_settings SET quick_notes = $1, platforms = $2, enable_shift = TRUE, enable_stock = TRUE, enable_ojol = TRUE, enable_kitchen_ticket = FALSE WHERE id = 1",
        [JSON.stringify(DEFAULT_QUICK_NOTES), JSON.stringify(DEFAULT_PLATFORMS)]
      );
    });
  }
}
