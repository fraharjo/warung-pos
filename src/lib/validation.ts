import { AppError } from "./errors";
import type {
  AdjustStockInput,
  CashMovementType,
  CloseShiftInput,
  CreateCashMovementInput,
  CreateMenuInput,
  CreateOrderInput,
  CreateShiftAdjustmentInput,
  CreateUserInput,
  MenuBundleItem,
  MenuVariant,
  OpenShiftInput,
  OrderStatus,
  PaymentMethod,
  PlatformConfig,
  RegisterStoreInput,
  SetOpeningStockItem,
  StoreSettings,
  UpdateMenuInput,
  UpdateUserInput,
  UserRole,
} from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IMAGE_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/;

function hasValidImageMagicBytes(
  mimeSubtype: string,
  base64Payload: string
): boolean {
  try {
    const header = Buffer.from(base64Payload.slice(0, 32), "base64");
    if (mimeSubtype === "png") {
      return (
        header.length >= 8 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47 &&
        header[4] === 0x0d &&
        header[5] === 0x0a &&
        header[6] === 0x1a &&
        header[7] === 0x0a
      );
    }
    if (mimeSubtype === "jpeg" || mimeSubtype === "jpg") {
      return (
        header.length >= 3 &&
        header[0] === 0xff &&
        header[1] === 0xd8 &&
        header[2] === 0xff
      );
    }
    if (mimeSubtype === "webp") {
      return (
        header.length >= 12 &&
        header.subarray(0, 4).toString("ascii") === "RIFF" &&
        header.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function validateImageDataUrl(raw: unknown, label: string): string {
  if (typeof raw !== "string") {
    throw new AppError(`Format ${label} tidak valid`, 400);
  }
  const value = raw.trim();
  if (value.length > 500_000) {
    throw new AppError(`Ukuran ${label} terlalu besar (maksimal ~350KB)`, 400);
  }
  if (value) {
    const match = IMAGE_DATA_URL_RE.exec(value);
    if (!match) {
      throw new AppError(
        `${label} harus berupa gambar PNG, JPEG, atau WebP`,
        400
      );
    }
    const [, subtype, base64Payload] = match;
    if (!hasValidImageMagicBytes(subtype, base64Payload)) {
      throw new AppError(
        `Isi file ${label} tidak sesuai dengan format gambar ${subtype.toUpperCase()}`,
        400
      );
    }
  }
  return value;
}

export function validateQuickNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new AppError("Daftar catatan cepat harus berupa array", 400);
  }
  if (raw.length > 12) {
    throw new AppError("Maksimal 12 catatan cepat", 400);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      throw new AppError("Setiap catatan cepat harus berupa teks", 400);
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > 30) {
      throw new AppError("Setiap catatan cepat maksimal 30 karakter", 400);
    }
    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(trimmed);
    }
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function parseJsonBody(
  request: Request
): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AppError("Format body JSON tidak valid", 400);
  }
  if (!isRecord(raw)) {
    throw new AppError("Body JSON harus berupa objek", 400);
  }
  return raw;
}

export function validateDateParam(value: string | null, fallback: string): string {
  if (!value) return fallback;
  if (!DATE_RE.test(value)) {
    throw new AppError("Format tanggal harus YYYY-MM-DD", 400);
  }
  return value;
}

export function clampLimit(
  raw: string | null,
  defaultVal: number,
  minVal: number,
  maxVal: number
): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultVal;
  return Math.min(maxVal, Math.max(minVal, Math.trunc(parsed)));
}

export function validateOrderStatus(raw: string | null): OrderStatus | "all" {
  if (!raw || raw === "all") return "all";
  if (raw === "completed" || raw === "cancelled") return raw;
  throw new AppError("Status pesanan tidak valid", 400);
}

export function validateLoginInput(body: Record<string, unknown>): {
  username: string;
  password: string;
} {
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) {
    throw new AppError("Username / email dan password wajib diisi", 400);
  }
  if (username.length > 120 || password.length > 128) {
    throw new AppError("Username / email maksimal 120 karakter dan password maksimal 128 karakter", 400);
  }
  return { username, password };
}

export function validateRegisterStoreInput(
  body: Record<string, unknown>
): RegisterStoreInput {
  const storeName =
    typeof body.storeName === "string" ? body.storeName.trim() : "";
  const ownerName =
    typeof body.ownerName === "string" ? body.ownerName.trim() : "";
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const username =
    typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const seedSampleMenus = Boolean(body.seedSampleMenus);

  if (!storeName || storeName.length < 2 || storeName.length > 80) {
    throw new AppError("Nama warung/usaha harus 2–80 karakter", 400);
  }
  if (!ownerName || ownerName.length < 2 || ownerName.length > 80) {
    throw new AppError("Nama pemilik harus 2–80 karakter", 400);
  }
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    throw new AppError("Format email tidak valid", 400);
  }
  if (!username || username.length < 3 || username.length > 40) {
    throw new AppError("Username harus 3–40 karakter", 400);
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    throw new AppError(
      "Username hanya boleh huruf, angka, titik, garis bawah, atau strip",
      400
    );
  }
  if (!password || password.length < 4 || password.length > 128) {
    throw new AppError("Password harus 4–128 karakter", 400);
  }

  return {
    storeName,
    ownerName,
    email,
    username,
    password,
    seedSampleMenus,
  };
}

export function validateCreateOrderInput(
  body: Record<string, unknown>
): CreateOrderInput {
  const paymentMethod = body.paymentMethod;
  if (
    paymentMethod !== "cash" &&
    paymentMethod !== "qris" &&
    paymentMethod !== "platform"
  ) {
    throw new AppError("Metode pembayaran tidak valid", 400);
  }

  let channel: string | undefined;
  if (body.channel !== undefined && body.channel !== null && body.channel !== "") {
    if (typeof body.channel !== "string" || !/^[a-z0-9-]{1,30}$/.test(body.channel)) {
      throw new AppError("Sumber order tidak valid", 400);
    }
    channel = body.channel;
  }
  const externalRef =
    typeof body.externalRef === "string"
      ? body.externalRef.trim().slice(0, 30)
      : undefined;

  const amountPaid =
    typeof body.amountPaid === "number" && Number.isFinite(body.amountPaid)
      ? body.amountPaid
      : 0;
  if (amountPaid < 0 || amountPaid > 1_000_000_000) {
    throw new AppError("Nominal pembayaran tidak valid", 400);
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new AppError("Pesanan minimal harus memiliki 1 menu", 400);
  }
  if (body.items.length > 100) {
    throw new AppError("Maksimal 100 baris item per pesanan", 400);
  }

  const items: Array<{
    menuId: number;
    quantity: number;
    variantName?: string;
    notes?: string;
  }> = [];
  for (const item of body.items) {
    if (!isRecord(item)) {
      throw new AppError("Format item pesanan tidak valid", 400);
    }
    const menuId = Number(item.menuId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu pada pesanan tidak valid", 400);
    }
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 999) {
      throw new AppError("Jumlah item harus antara 1 sampai 999", 400);
    }
    const variantName =
      typeof item.variantName === "string"
        ? item.variantName.trim().slice(0, 40)
        : "";
    const itemNotes =
      typeof item.notes === "string" ? item.notes.trim().slice(0, 120) : "";
    items.push({
      menuId,
      quantity,
      variantName: variantName || undefined,
      notes: itemNotes || undefined,
    });
  }

  const customerName =
    typeof body.customerName === "string"
      ? body.customerName.trim().slice(0, 70)
      : undefined;
  const notes =
    typeof body.notes === "string" ? body.notes.trim().slice(0, 120) : undefined;

  return {
    customerName,
    paymentMethod: paymentMethod as PaymentMethod,
    amountPaid,
    notes,
    channel,
    externalRef,
    items,
  };
}

function slugifyPlatform(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

export function validatePlatforms(raw: unknown): PlatformConfig[] {
  if (!Array.isArray(raw)) {
    throw new AppError("Daftar platform harus berupa array", 400);
  }
  if (raw.length > 8) {
    throw new AppError("Maksimal 8 platform ojol", 400);
  }
  const usedSlugs = new Set<string>(["direct"]);
  const usedNames = new Set<string>();
  const result: PlatformConfig[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new AppError("Format platform tidak valid", 400);
    }
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name || name.length > 24) {
      throw new AppError("Nama platform wajib diisi (maksimal 24 karakter)", 400);
    }
    if (usedNames.has(name.toLowerCase())) {
      throw new AppError(`Platform "${name}" duplikat`, 400);
    }
    usedNames.add(name.toLowerCase());

    const commissionPct = Number(item.commissionPct);
    if (!Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct > 100) {
      throw new AppError("Komisi harus antara 0 sampai 100 persen", 400);
    }

    const markupPct =
      item.markupPct === undefined ? 0 : Number(item.markupPct);
    if (!Number.isFinite(markupPct) || markupPct < 0 || markupPct > 200) {
      throw new AppError("Markup harga harus antara 0 sampai 200 persen", 400);
    }

    let slug =
      typeof item.slug === "string" && /^[a-z0-9-]{1,30}$/.test(item.slug)
        ? item.slug
        : slugifyPlatform(name);
    if (!slug) {
      throw new AppError("Nama platform harus mengandung huruf atau angka", 400);
    }
    const baseSlug = slug;
    let counter = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${counter++}`.slice(0, 30);
    }
    usedSlugs.add(slug);
    result.push({
      slug,
      name,
      commissionPct: Math.round(commissionPct * 100) / 100,
      markupPct: Math.round(markupPct * 100) / 100,
      isActive: item.isActive === undefined ? true : Boolean(item.isActive),
    });
  }
  return result;
}

function validatePlatformPrices(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) {
    throw new AppError("Format harga ojol khusus tidak valid", 400);
  }
  const out: Record<string, number> = {};
  const entries = Object.entries(raw);
  if (entries.length > 20) {
    throw new AppError("Terlalu banyak override harga platform", 400);
  }
  for (const [slug, val] of entries) {
    if (!/^[a-z0-9-]{1,30}$/.test(slug)) continue;
    if (val === "" || val === null || val === undefined) continue;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > 9_999_999) {
      throw new AppError("Harga ojol khusus harus antara Rp 0 sampai Rp 9.999.999", 400);
    }
    if (num > 0) {
      out[slug] = Math.round(num);
    }
  }
  return out;
}

function validateBundleItems(raw: unknown): MenuBundleItem[] {
  if (!Array.isArray(raw)) {
    throw new AppError("Format isi paket tidak valid", 400);
  }
  if (raw.length > 20) {
    throw new AppError("Maksimal 20 item dalam satu paket", 400);
  }
  const merged = new Map<number, number>();
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new AppError("Format komponen paket tidak valid", 400);
    }
    const menuId = Number(item.menuId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu komponen paket tidak valid", 400);
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new AppError("Jumlah komponen paket harus antara 1 sampai 50", 400);
    }
    merged.set(menuId, (merged.get(menuId) ?? 0) + quantity);
  }
  return Array.from(merged.entries()).map(([menuId, quantity]) => ({
    menuId,
    quantity,
  }));
}

function validateMenuVariants(raw: unknown): MenuVariant[] {
  if (!Array.isArray(raw)) {
    throw new AppError("Format varian menu tidak valid", 400);
  }
  if (raw.length > 10) {
    throw new AppError("Maksimal 10 varian per menu", 400);
  }
  const seen = new Set<string>();
  const result: MenuVariant[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new AppError("Format item varian tidak valid", 400);
    }
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name || name.length > 40) {
      throw new AppError("Nama varian wajib diisi (maksimal 40 karakter)", 400);
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      throw new AppError(`Nama varian "${name}" duplikat`, 400);
    }
    seen.add(key);

    const price = Number(item.price);
    if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
      throw new AppError(`Harga varian "${name}" tidak valid`, 400);
    }
    const costPrice =
      item.costPrice === undefined || item.costPrice === null || item.costPrice === ""
        ? 0
        : Number(item.costPrice);
    if (!Number.isFinite(costPrice) || costPrice < 0 || costPrice > 100_000_000) {
      throw new AppError(`Harga modal (HPP) varian "${name}" tidak valid`, 400);
    }
    result.push({
      name,
      price: Math.round(price),
      costPrice: Math.round(costPrice),
    });
  }
  return result;
}

export function validateCreateMenuInput(
  body: Record<string, unknown>
): CreateMenuInput {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) {
    throw new AppError("Nama menu wajib diisi (maksimal 80 karakter)", 400);
  }
  const category = typeof body.category === "string" ? body.category.trim() : "";
  if (!category || category.length > 50) {
    throw new AppError("Kategori menu wajib diisi", 400);
  }
  const variants =
    body.variants !== undefined
      ? validateMenuVariants(body.variants)
      : undefined;

  let price = Number(body.price);
  if (variants && variants.length > 0 && (!Number.isFinite(price) || price === 0)) {
    price = Math.min(...variants.map((v) => v.price));
  }
  if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
    throw new AppError("Harga menu tidak valid", 400);
  }
  const costPrice =
    body.costPrice === undefined || body.costPrice === null || body.costPrice === ""
      ? 0
      : Number(body.costPrice);
  if (!Number.isFinite(costPrice) || costPrice < 0 || costPrice > 100_000_000) {
    throw new AppError("Harga modal (HPP) tidak valid", 400);
  }
  const trackStock = Boolean(body.trackStock);
  const stock =
    body.stock !== undefined ? Number(body.stock) : 0;
  if (!Number.isFinite(stock) || stock < 0 || stock > 100_000) {
    throw new AppError("Stok awal tidak valid", 400);
  }
  const sortOrder =
    body.sortOrder !== undefined ? Number(body.sortOrder) : undefined;
  if (sortOrder !== undefined && (!Number.isFinite(sortOrder) || sortOrder < 0 || sortOrder > 10_000)) {
    throw new AppError("Urutan menu tidak valid", 400);
  }

  const imageUrl =
    body.imageUrl !== undefined
      ? validateImageDataUrl(body.imageUrl, "Foto menu")
      : undefined;
  const platformPrices =
    body.platformPrices !== undefined
      ? validatePlatformPrices(body.platformPrices)
      : undefined;
  const bundleItems =
    body.bundleItems !== undefined
      ? validateBundleItems(body.bundleItems)
      : undefined;

  const effectivePrice =
    variants && variants.length > 0
      ? Math.min(...variants.map((v) => v.price))
      : Math.round(price);

  return {
    name,
    category,
    price: effectivePrice,
    costPrice: Math.round(costPrice),
    variants,
    trackStock: bundleItems && bundleItems.length > 0 ? false : trackStock,
    stock: bundleItems && bundleItems.length > 0 ? 0 : Math.trunc(stock),
    sortOrder: sortOrder !== undefined ? Math.trunc(sortOrder) : undefined,
    imageUrl,
    platformPrices,
    bundleItems,
  };
}

export function validateUpdateMenuInput(
  body: Record<string, unknown>
): UpdateMenuInput {
  const out: UpdateMenuInput = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 80) {
      throw new AppError("Nama menu tidak valid (maksimal 80 karakter)", 400);
    }
    out.name = body.name.trim();
  }
  if (body.category !== undefined) {
    if (typeof body.category !== "string" || !body.category.trim() || body.category.trim().length > 50) {
      throw new AppError("Kategori menu tidak valid", 400);
    }
    out.category = body.category.trim();
  }
  if (body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
      throw new AppError("Harga menu tidak valid", 400);
    }
    out.price = Math.round(price);
  }
  if (body.costPrice !== undefined) {
    const costPrice =
      body.costPrice === null || body.costPrice === ""
        ? 0
        : Number(body.costPrice);
    if (!Number.isFinite(costPrice) || costPrice < 0 || costPrice > 100_000_000) {
      throw new AppError("Harga modal (HPP) tidak valid", 400);
    }
    out.costPrice = Math.round(costPrice);
  }
  if (body.variants !== undefined) {
    out.variants = validateMenuVariants(body.variants);
    if (out.variants.length > 0) {
      out.price = Math.min(...out.variants.map((v) => v.price));
    }
  }
  if (body.trackStock !== undefined) {
    out.trackStock = Boolean(body.trackStock);
  }
  if (body.isActive !== undefined) {
    out.isActive = Boolean(body.isActive);
  }
  if (body.isArchived !== undefined) {
    out.isArchived = Boolean(body.isArchived);
  }
  if (body.sortOrder !== undefined) {
    const sortOrder = Number(body.sortOrder);
    if (!Number.isFinite(sortOrder) || sortOrder < 0 || sortOrder > 10_000) {
      throw new AppError("Urutan menu tidak valid", 400);
    }
    out.sortOrder = Math.trunc(sortOrder);
  }
  if (body.imageUrl !== undefined) {
    out.imageUrl = validateImageDataUrl(body.imageUrl, "Foto menu");
  }
  if (body.platformPrices !== undefined) {
    out.platformPrices = validatePlatformPrices(body.platformPrices);
  }
  if (body.bundleItems !== undefined) {
    out.bundleItems = validateBundleItems(body.bundleItems);
    if (out.bundleItems.length > 0) {
      out.trackStock = false;
    }
  }
  return out;
}

export function validateAdjustStockInput(
  raw: unknown
): AdjustStockInput {
  if (!isRecord(raw)) {
    throw new AppError("Format data stok tidak valid", 400);
  }
  const menuId = Number(raw.menuId);
  const changeAmount = Number(raw.changeAmount);
  const reason = raw.reason;
  if (!Number.isInteger(menuId) || menuId <= 0) {
    throw new AppError("ID menu tidak valid", 400);
  }
  if (!Number.isInteger(changeAmount) || changeAmount === 0 || Math.abs(changeAmount) > 100_000) {
    throw new AppError("Perubahan stok harus bilangan bulat bukan nol", 400);
  }
  if (reason !== "restock" && reason !== "adjustment") {
    throw new AppError("Alasan perubahan stok tidak valid", 400);
  }
  const note =
    typeof raw.note === "string" ? raw.note.trim().slice(0, 200) : undefined;

  return { menuId, changeAmount, reason, note };
}

export function validateSetOpeningStockItems(
  raw: unknown
): SetOpeningStockItem[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) {
    throw new AppError("Daftar stok awal hari ini tidak valid", 400);
  }
  const result: SetOpeningStockItem[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new AppError("Format item stok awal tidak valid", 400);
    }
    const menuId = Number(item.menuId);
    const openingStock = Number(item.openingStock);
    if (!Number.isInteger(menuId) || menuId <= 0) {
      throw new AppError("ID menu tidak valid", 400);
    }
    if (
      !Number.isInteger(openingStock) ||
      openingStock < 0 ||
      openingStock > 100_000
    ) {
      throw new AppError("Stok awal harus bilangan bulat 0 sampai 100.000", 400);
    }
    result.push({ menuId, openingStock });
  }
  return result;
}

export function validateCreateUserInput(
  body: Record<string, unknown>
): CreateUserInput {
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const role = body.role;

  if (!username || username.length < 3 || username.length > 40) {
    throw new AppError("Username harus 3–40 karakter", 400);
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    throw new AppError("Username hanya boleh huruf, angka, titik, garis bawah, atau strip", 400);
  }
  if (email && (email.length > 120 || !EMAIL_RE.test(email))) {
    throw new AppError("Format email tidak valid", 400);
  }
  if (!name || name.length > 80) {
    throw new AppError("Nama lengkap wajib diisi (maksimal 80 karakter)", 400);
  }
  if (!password || password.length < 4 || password.length > 128) {
    throw new AppError("Password harus 4–128 karakter", 400);
  }
  if (role !== "admin" && role !== "kasir") {
    throw new AppError("Role harus admin atau kasir", 400);
  }
  return { username, email, name, password, role: role as UserRole };
}

export function validateUpdateUserInput(
  body: Record<string, unknown>
): UpdateUserInput {
  const out: UpdateUserInput = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 80) {
      throw new AppError("Nama lengkap tidak valid (maksimal 80 karakter)", 400);
    }
    out.name = body.name.trim();
  }
  if (body.email !== undefined) {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email && (email.length > 120 || !EMAIL_RE.test(email))) {
      throw new AppError("Format email tidak valid", 400);
    }
    out.email = email;
  }
  if (body.role !== undefined) {
    if (body.role !== "admin" && body.role !== "kasir") {
      throw new AppError("Role harus admin atau kasir", 400);
    }
    out.role = body.role as UserRole;
  }
  if (body.isActive !== undefined) {
    out.isActive = Boolean(body.isActive);
  }
  if (body.password !== undefined && body.password !== "") {
    if (typeof body.password !== "string" || body.password.length < 4 || body.password.length > 128) {
      throw new AppError("Password harus 4–128 karakter", 400);
    }
    out.password = body.password;
  }
  return out;
}

export function validateUpdateSettingsInput(
  body: Record<string, unknown>
): Partial<StoreSettings> {
  const out: Partial<StoreSettings> = {};
  if (body.storeName !== undefined) {
    if (typeof body.storeName !== "string" || !body.storeName.trim() || body.storeName.trim().length > 80) {
      throw new AppError("Nama toko tidak valid (maksimal 80 karakter)", 400);
    }
    out.storeName = body.storeName.trim();
  }
  if (body.storeAddress !== undefined) {
    if (typeof body.storeAddress !== "string" || body.storeAddress.length > 200) {
      throw new AppError("Alamat toko maksimal 200 karakter", 400);
    }
    out.storeAddress = body.storeAddress.trim();
  }
  if (body.storePhone !== undefined) {
    if (typeof body.storePhone !== "string" || body.storePhone.length > 40) {
      throw new AppError("Nomor telepon maksimal 40 karakter", 400);
    }
    out.storePhone = body.storePhone.trim();
  }
  if (body.receiptFooter !== undefined) {
    if (typeof body.receiptFooter !== "string" || body.receiptFooter.length > 200) {
      throw new AppError("Footer struk maksimal 200 karakter", 400);
    }
    out.receiptFooter = body.receiptFooter.trim();
  }
  if (body.storeLogo !== undefined) {
    out.storeLogo = validateImageDataUrl(body.storeLogo, "Logo toko");
  }
  if (body.qrisImage !== undefined) {
    out.qrisImage = validateImageDataUrl(body.qrisImage, "Gambar QRIS");
  }
  if (body.quickNotes !== undefined) {
    out.quickNotes = validateQuickNotes(body.quickNotes);
  }
  if (body.platforms !== undefined) {
    out.platforms = validatePlatforms(body.platforms);
  }
  if (body.blindShiftClose !== undefined) {
    out.blindShiftClose = Boolean(body.blindShiftClose);
  }
  if (body.enableShift !== undefined) {
    out.enableShift = Boolean(body.enableShift);
  }
  if (body.enableStock !== undefined) {
    out.enableStock = Boolean(body.enableStock);
  }
  if (body.enableOjol !== undefined) {
    out.enableOjol = Boolean(body.enableOjol);
  }
  if (body.enableKitchenTicket !== undefined) {
    out.enableKitchenTicket = Boolean(body.enableKitchenTicket);
  }
  return out;
}

export function validateFeatureFlagsInput(
  body: Record<string, unknown>
): Pick<StoreSettings, "enableShift" | "enableStock" | "enableOjol"> {
  return {
    enableShift: body.enableShift === undefined ? true : Boolean(body.enableShift),
    enableStock: body.enableStock === undefined ? true : Boolean(body.enableStock),
    enableOjol: body.enableOjol === undefined ? true : Boolean(body.enableOjol),
  };
}

export function validateOpenShiftInput(
  body: Record<string, unknown>
): OpenShiftInput {
  const openingCash = Number(body.openingCash);
  if (!Number.isFinite(openingCash) || openingCash < 0 || openingCash > 9_999_999_999) {
    throw new AppError("Modal awal harus antara Rp 0 sampai Rp 9.999.999.999", 400);
  }
  return { openingCash: Math.round(openingCash) };
}

export function validateCashMovementInput(
  body: Record<string, unknown>
): CreateCashMovementInput {
  const type = body.type === "in" ? "in" : "out";
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 9_999_999_999) {
    throw new AppError("Nominal kas harus antara Rp 1 sampai Rp 9.999.999.999", 400);
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || reason.length > 50) {
    throw new AppError("Alasan wajib diisi (maksimal 50 karakter)", 400);
  }
  const note =
    typeof body.note === "string" ? body.note.trim().slice(0, 100) : "";
  return {
    type: type as CashMovementType,
    amount: Math.round(amount),
    reason,
    note,
  };
}

export function validateCloseShiftInput(
  body: Record<string, unknown>
): CloseShiftInput {
  const actualCash = Number(body.actualCash);
  if (!Number.isFinite(actualCash) || actualCash < 0 || actualCash > 9_999_999_999) {
    throw new AppError("Nominal uang fisik di laci harus antara Rp 0 sampai Rp 9.999.999.999", 400);
  }
  const retainedCash =
    body.retainedCash === undefined ? 0 : Number(body.retainedCash);
  if (!Number.isFinite(retainedCash) || retainedCash < 0 || retainedCash > 9_999_999_999) {
    throw new AppError("Nominal modal besok harus antara Rp 0 sampai Rp 9.999.999.999", 400);
  }
  const notes =
    typeof body.notes === "string" ? body.notes.trim().slice(0, 100) : "";
  const forceClose = Boolean(body.forceClose);
  return {
    actualCash: Math.round(actualCash),
    retainedCash: Math.round(retainedCash),
    notes,
    forceClose,
  };
}

export function validateShiftAdjustmentInput(
  body: Record<string, unknown>
): CreateShiftAdjustmentInput {
  const amountDelta = Number(body.amountDelta);
  if (
    !Number.isFinite(amountDelta) ||
    amountDelta === 0 ||
    Math.abs(amountDelta) > 100_000_000
  ) {
    throw new AppError("Nominal koreksi harus bukan nol", 400);
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || reason.length < 3 || reason.length > 300) {
    throw new AppError("Alasan koreksi wajib diisi (3–300 karakter)", 400);
  }
  return {
    amountDelta: Math.round(amountDelta),
    reason,
  };
}
