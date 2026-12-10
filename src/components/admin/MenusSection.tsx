"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  Plus,
  Pencil,
  Archive,
  RotateCcw,
  Trash2,
  X,
  Tag,
  Search,
  ArrowUp,
  ArrowDown,
  GripVertical,
  ImagePlus,
  Layers,
  Bike,
} from "lucide-react";
import { CATEGORY_LABELS, formatRupiah } from "@/lib/format";
import { computeChannelPrice } from "@/lib/channels";
import { resizeImageFileToDataUrl } from "@/lib/image-client";
import type {
  CategoryItem,
  Menu,
  MenuBundleItem,
  MenuCategory,
  MenuVariant,
  PlatformConfig,
} from "@/lib/types";
import { ConfirmModal } from "../ConfirmModal";

type MenuSortOption =
  | "default"
  | "name_asc"
  | "name_desc"
  | "price_asc"
  | "price_desc"
  | "stock_desc";

type MenuStatusFilter = "all" | "active" | "inactive" | "archived";

const MAX_MENU_NAME_LENGTH = 50;
const MAX_CATEGORY_NAME_LENGTH = 30;
const MAX_MENU_PRICE = 9_999_999;
const MAX_PRICE_DIGITS = 7;

function sanitizeDigits(value: string, maxDigits = MAX_PRICE_DIGITS): string {
  const digits = value.replace(/\D/g, "").slice(0, maxDigits);
  return digits.replace(/^0+(?=\d)/, "");
}

interface MenuFormErrors {
  name?: string;
  price?: string;
  costPrice?: string;
  variants?: string;
  stock?: string;
  bundle?: string;
}

interface VariantDraft {
  name: string;
  price: string;
  costPrice: string;
}

interface MenusSectionProps {
  initialMenus: Menu[];
  categories: CategoryItem[];
  platforms?: PlatformConfig[];
  enableStock?: boolean;
  enableOjol?: boolean;
  onCategoriesChange: (categories: CategoryItem[]) => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

export function MenusSection({
  initialMenus,
  categories,
  platforms = [],
  enableStock = true,
  enableOjol = true,
  onCategoriesChange,
  onNotify,
}: MenusSectionProps) {
  const formModalTitleId = useId();
  const [menus, setMenus] = useState<Menu[]>(initialMenus);

  // Category manager state
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [deleteCatTarget, setDeleteCatTarget] = useState<CategoryItem | null>(
    null
  );
  const [deletingCategory, setDeletingCategory] = useState(false);

  // Unified Add / Edit Menu modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState<Menu | null>(null);
  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState<MenuCategory>(
    categories[0]?.slug || "makanan"
  );
  const [formPrice, setFormPrice] = useState("");
  const [formCostPrice, setFormCostPrice] = useState("");
  const [formHasVariants, setFormHasVariants] = useState(false);
  const [formVariants, setFormVariants] = useState<VariantDraft[]>([]);
  const [formTrackStock, setFormTrackStock] = useState(false);
  const [formStock, setFormStock] = useState("0");
  const [formImageUrl, setFormImageUrl] = useState("");
  const [formPlatformPrices, setFormPlatformPrices] = useState<
    Record<string, string>
  >({});
  const [formIsBundle, setFormIsBundle] = useState(false);
  const [formBundleItems, setFormBundleItems] = useState<MenuBundleItem[]>([]);
  const [bundlePickId, setBundlePickId] = useState<string>("");
  const [formErrors, setFormErrors] = useState<MenuFormErrors>({});
  const [saving, setSaving] = useState(false);

  // Archive & Delete confirmation state
  const [archiveTarget, setArchiveTarget] = useState<Menu | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Menu | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Filter & Sort state
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<MenuStatusFilter>("all");
  const [sortBy, setSortBy] = useState<MenuSortOption>("default");
  const [searchQuery, setSearchQuery] = useState("");

  // Reorder & Drag-and-Drop state
  const [reordering, setReordering] = useState(false);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);

  const activePlatforms = useMemo(
    () => (enableOjol ? platforms.filter((p) => p.isActive !== false) : []),
    [platforms, enableOjol]
  );

  const menuById = useMemo(
    () => new Map(menus.map((m) => [m.id, m])),
    [menus]
  );

  // Non-archived, non-bundle menus available as bundle components
  const componentCandidates = useMemo(
    () =>
      menus.filter(
        (m) =>
          !m.isArchived &&
          (m.bundleItems ?? []).length === 0 &&
          m.id !== editingMenu?.id
      ),
    [menus, editingMenu]
  );

  const archivedCount = useMemo(
    () => menus.filter((m) => m.isArchived).length,
    [menus]
  );

  const categoryNameMap = Object.fromEntries(
    categories.map((c) => [c.slug, c.name])
  );

  function getCategoryLabel(slug: string): string {
    return categoryNameMap[slug] || CATEGORY_LABELS[slug] || slug;
  }

  function formatBundleSummary(items?: MenuBundleItem[]): string {
    if (!items || items.length === 0) return "";
    return items
      .map((bi) => {
        const comp = menuById.get(bi.menuId);
        return `${bi.quantity}× ${comp?.name ?? `Menu #${bi.menuId}`}`;
      })
      .join(" + ");
  }

  const filteredAndSortedMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = menus.filter((m) => {
      if (filterStatus === "archived") {
        if (!m.isArchived) return false;
      } else {
        if (m.isArchived) return false;
        if (filterStatus === "active" && !m.isActive) return false;
        if (filterStatus === "inactive" && m.isActive) return false;
      }
      if (filterCategory !== "all" && m.category !== filterCategory) {
        return false;
      }
      if (q && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });

    if (sortBy === "default") return list;

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case "name_asc":
          return a.name.localeCompare(b.name, "id");
        case "name_desc":
          return b.name.localeCompare(a.name, "id");
        case "price_asc":
          return a.price - b.price || a.name.localeCompare(b.name, "id");
        case "price_desc":
          return b.price - a.price || a.name.localeCompare(b.name, "id");
        case "stock_desc": {
          const aStock = a.trackStock ? a.stock : -1;
          const bStock = b.trackStock ? b.stock : -1;
          return bStock - aStock || a.name.localeCompare(b.name, "id");
        }
        default:
          return 0;
      }
    });
  }, [menus, filterCategory, filterStatus, sortBy, searchQuery]);

  const hasActiveFilter =
    filterCategory !== "all" ||
    filterStatus !== "all" ||
    sortBy !== "default" ||
    searchQuery.trim().length > 0;

  function resetFilters() {
    setFilterCategory("all");
    setFilterStatus("all");
    setSortBy("default");
    setSearchQuery("");
  }

  const nonArchivedMenus = useMemo(
    () => menus.filter((m) => !m.isArchived),
    [menus]
  );

  const canReorder =
    !hasActiveFilter && !formOpen && nonArchivedMenus.length > 1;

  async function persistReorder(nextVisible: Menu[], previousMenus: Menu[]) {
    const archivedMenus = previousMenus.filter((m) => m.isArchived);
    const merged = [...nextVisible, ...archivedMenus];
    setMenus(merged);
    setReordering(true);
    try {
      const res = await fetch("/api/menus/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderedIds: merged.map((m) => m.id) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMenus(previousMenus);
        onNotify("error", data.error || "Gagal menyimpan urutan menu");
        return;
      }
      await reloadMenus();
      onNotify("success", "Urutan kartu menu di kasir diperbarui");
    } catch {
      setMenus(previousMenus);
      onNotify("error", "Koneksi gagal saat menyimpan urutan menu");
    } finally {
      setReordering(false);
    }
  }

  function moveMenu(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= nonArchivedMenus.length || reordering) {
      return;
    }
    const prev = [...menus];
    const nextVisible = [...nonArchivedMenus];
    const [moved] = nextVisible.splice(index, 1);
    nextVisible.splice(targetIdx, 0, moved);
    persistReorder(nextVisible, prev);
  }

  function handleDropOnMenu(targetId: number) {
    if (draggingId === null || draggingId === targetId || reordering) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    const fromIdx = nonArchivedMenus.findIndex((m) => m.id === draggingId);
    const toIdx = nonArchivedMenus.findIndex((m) => m.id === targetId);
    setDraggingId(null);
    setDragOverId(null);
    if (fromIdx === -1 || toIdx === -1) return;
    const prev = [...menus];
    const nextVisible = [...nonArchivedMenus];
    const [moved] = nextVisible.splice(fromIdx, 1);
    nextVisible.splice(toIdx, 0, moved);
    persistReorder(nextVisible, prev);
  }

  async function reloadMenus() {
    try {
      const res = await fetch(
        "/api/menus?includeInactive=true&includeArchived=true"
      );
      if (!res.ok) {
        onNotify("error", "Gagal memuat daftar menu");
        return;
      }
      const data = await res.json();
      setMenus(data.menus);
    } catch {
      onNotify("error", "Koneksi gagal saat memuat daftar menu");
    }
  }

  async function reloadCategories() {
    try {
      const res = await fetch("/api/categories");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.categories)) {
          onCategoriesChange(data.categories);
        }
      }
    } catch {
      // Keep current list on transient error
    }
  }

  useEffect(() => {
    reloadMenus();
    reloadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openAddModal() {
    setEditingMenu(null);
    setFormName("");
    setFormCategory(categories[0]?.slug || "makanan");
    setFormPrice("");
    setFormCostPrice("");
    setFormHasVariants(false);
    setFormVariants([]);
    setFormTrackStock(false);
    setFormStock("0");
    setFormImageUrl("");
    setFormPlatformPrices({});
    setFormIsBundle(false);
    setFormBundleItems([]);
    setBundlePickId("");
    setFormErrors({});
    setFormOpen(true);
  }

  function openEditModal(menu: Menu) {
    setEditingMenu(menu);
    setFormName(menu.name);
    setFormCategory(menu.category);
    setFormPrice(String(menu.price));
    setFormCostPrice(menu.costPrice && menu.costPrice > 0 ? String(menu.costPrice) : "");
    const existingVariants = menu.variants ?? [];
    setFormHasVariants(existingVariants.length > 0);
    setFormVariants(
      existingVariants.map((v) => ({
        name: v.name,
        price: String(v.price),
        costPrice: v.costPrice && v.costPrice > 0 ? String(v.costPrice) : "",
      }))
    );
    setFormTrackStock(menu.trackStock);
    setFormStock(String(menu.stock));
    setFormImageUrl(menu.imageUrl ?? "");
    const pp: Record<string, string> = {};
    for (const [slug, price] of Object.entries(menu.platformPrices ?? {})) {
      if (price > 0) pp[slug] = String(price);
    }
    setFormPlatformPrices(pp);
    const existingBundles = menu.bundleItems ?? [];
    setFormIsBundle(existingBundles.length > 0);
    setFormBundleItems(existingBundles.map((b) => ({ ...b })));
    setBundlePickId("");
    setFormErrors({});
    setFormOpen(true);
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError("Nama kategori wajib diisi.");
      return;
    }
    if (trimmed.length < 2) {
      setCategoryError("Nama kategori minimal 2 karakter.");
      return;
    }
    if (trimmed.length > MAX_CATEGORY_NAME_LENGTH) {
      setCategoryError(
        `Nama kategori maksimal ${MAX_CATEGORY_NAME_LENGTH} karakter.`
      );
      return;
    }
    const normalizedSlug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!normalizedSlug) {
      setCategoryError("Nama kategori harus mengandung huruf atau angka.");
      return;
    }
    if (
      categories.some(
        (c) =>
          c.name.trim().toLowerCase() === trimmed.toLowerCase() ||
          c.slug.toLowerCase() === normalizedSlug
      )
    ) {
      setCategoryError(`Kategori "${trimmed}" sudah ada. Gunakan nama lain.`);
      return;
    }
    setCategoryError(null);
    setAddingCategory(true);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = data.error || "Gagal menambah kategori";
        setCategoryError(message);
        onNotify("error", message);
        return;
      }
      onNotify("success", `Kategori "${data.category.name}" ditambahkan`);
      setNewCategoryName("");
      setCategoryError(null);
      await reloadCategories();
    } catch {
      onNotify("error", "Koneksi gagal saat menambah kategori");
    } finally {
      setAddingCategory(false);
    }
  }

  async function confirmDeleteCategory() {
    if (!deleteCatTarget) return;
    setDeletingCategory(true);
    try {
      const res = await fetch(
        `/api/categories/${encodeURIComponent(deleteCatTarget.slug)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menghapus kategori");
        return;
      }
      onNotify("success", `Kategori "${deleteCatTarget.name}" dihapus`);
      setDeleteCatTarget(null);
      await reloadCategories();
    } catch {
      onNotify("error", "Koneksi gagal saat menghapus kategori");
    } finally {
      setDeletingCategory(false);
    }
  }

  async function handleMenuImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onNotify("error", "Pilih file gambar (PNG, JPG, atau WebP)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify("error", "Ukuran file gambar maksimal 5MB");
      return;
    }
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, {
        maxDim: 640,
        mimeType: "image/jpeg",
        quality: 0.78,
      });
      setFormImageUrl(dataUrl);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Gagal memproses foto menu"
      );
    }
  }

  function addBundleComponent() {
    const pickedId = Number(bundlePickId);
    if (!Number.isInteger(pickedId) || pickedId <= 0) return;
    setFormBundleItems((prev) => {
      const existing = prev.find((b) => b.menuId === pickedId);
      if (existing) {
        return prev.map((b) =>
          b.menuId === pickedId
            ? { ...b, quantity: Math.min(50, b.quantity + 1) }
            : b
        );
      }
      return [...prev, { menuId: pickedId, quantity: 1 }];
    });
    setBundlePickId("");
    if (formErrors.bundle) {
      setFormErrors((prev) => ({ ...prev, bundle: undefined }));
    }
  }

  async function handleSubmitMenu(e: React.FormEvent) {
    e.preventDefault();
    const errors: MenuFormErrors = {};
    const trimmedName = formName.trim();
    if (!trimmedName) {
      errors.name = "Nama menu wajib diisi.";
    } else if (trimmedName.length < 2) {
      errors.name = "Nama menu minimal 2 karakter.";
    } else if (trimmedName.length > MAX_MENU_NAME_LENGTH) {
      errors.name = `Nama menu maksimal ${MAX_MENU_NAME_LENGTH} karakter.`;
    } else if (
      menus.some(
        (m) =>
          !m.isArchived &&
          m.id !== editingMenu?.id &&
          m.name.trim().toLowerCase() === trimmedName.toLowerCase()
      )
    ) {
      errors.name = `Menu "${trimmedName}" sudah ada. Gunakan nama lain.`;
    }

    const trimmedPrice = formPrice.trim();
    const parsedPrice = Number(trimmedPrice);
    if (!formHasVariants) {
      if (!trimmedPrice) {
        errors.price = "Harga menu wajib diisi.";
      } else if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
        errors.price = "Harga tidak boleh kurang dari Rp 0.";
      } else if (parsedPrice > MAX_MENU_PRICE) {
        errors.price = "Harga maksimal Rp 9.999.999 (7 digit).";
      }
    }

    const parsedCostPrice = formCostPrice.trim() ? Number(formCostPrice.trim()) : 0;
    if (
      Number.isNaN(parsedCostPrice) ||
      parsedCostPrice < 0 ||
      parsedCostPrice > MAX_MENU_PRICE
    ) {
      errors.costPrice = "Harga modal (HPP) harus antara Rp 0 – Rp 9.999.999.";
    }

    const variantsPayload: MenuVariant[] = [];
    if (formHasVariants) {
      if (formVariants.length === 0) {
        errors.variants = "Tambahkan minimal 1 varian (misal Regular / Large).";
      } else {
        const seenNames = new Set<string>();
        for (const v of formVariants) {
          const vName = v.name.trim();
          const vPrice = Number(v.price.trim());
          const vCost = v.costPrice.trim() ? Number(v.costPrice.trim()) : 0;
          if (!vName || vName.length > 40) {
            errors.variants = "Setiap varian wajib punya nama (maks 40 karakter).";
            break;
          }
          if (seenNames.has(vName.toLowerCase())) {
            errors.variants = `Nama varian "${vName}" tidak boleh duplikat.`;
            break;
          }
          seenNames.add(vName.toLowerCase());
          if (!v.price.trim() || Number.isNaN(vPrice) || vPrice < 0 || vPrice > MAX_MENU_PRICE) {
            errors.variants = `Harga varian "${vName}" tidak valid.`;
            break;
          }
          if (Number.isNaN(vCost) || vCost < 0 || vCost > MAX_MENU_PRICE) {
            errors.variants = `HPP varian "${vName}" tidak valid.`;
            break;
          }
          variantsPayload.push({
            name: vName,
            price: Math.round(vPrice),
            costPrice: Math.round(vCost),
          });
        }
      }
    }

    const effectivePrice =
      formHasVariants && variantsPayload.length > 0
        ? Math.min(...variantsPayload.map((v) => v.price))
        : Math.round(parsedPrice);

    if (!editingMenu && !formIsBundle && formTrackStock) {
      const parsedStock = Number(formStock.trim());
      if (
        formStock.trim() === "" ||
        Number.isNaN(parsedStock) ||
        !Number.isInteger(parsedStock) ||
        parsedStock < 0
      ) {
        errors.stock = "Stok awal harus bilangan bulat ≥ 0.";
      }
    }

    if (formIsBundle && formBundleItems.length === 0) {
      errors.bundle = "Pilih minimal 1 menu komponen untuk paket ini.";
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const platformPricesPayload: Record<string, number> = {};
    for (const [slug, val] of Object.entries(formPlatformPrices)) {
      const num = Number(val.trim());
      if (Number.isFinite(num) && num > 0) {
        platformPricesPayload[slug] = Math.round(num);
      }
    }

    const bundlePayload = formIsBundle ? formBundleItems : [];

    setFormErrors({});
    setSaving(true);
    try {
      const url = editingMenu ? `/api/menus/${editingMenu.id}` : "/api/menus";
      const method = editingMenu ? "PATCH" : "POST";
      const payload = editingMenu
        ? {
            name: trimmedName,
            category: formCategory,
            price: effectivePrice,
            costPrice: Math.round(parsedCostPrice),
            variants: variantsPayload,
            trackStock: formIsBundle ? false : formTrackStock,
            imageUrl: formImageUrl,
            platformPrices: platformPricesPayload,
            bundleItems: bundlePayload,
          }
        : {
            name: trimmedName,
            category: formCategory,
            price: effectivePrice,
            costPrice: Math.round(parsedCostPrice),
            variants: variantsPayload,
            trackStock: formIsBundle ? false : formTrackStock,
            stock: !formIsBundle && formTrackStock ? Number(formStock) : 0,
            imageUrl: formImageUrl,
            platformPrices: platformPricesPayload,
            bundleItems: bundlePayload,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan menu");
        return;
      }
      onNotify(
        "success",
        editingMenu
          ? `Menu "${data.menu.name}" diperbarui`
          : `Menu "${data.menu.name}" ditambahkan`
      );
      setFormOpen(false);
      await reloadMenus();
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan menu");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(menu: Menu) {
    try {
      const res = await fetch(`/api/menus/${menu.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !menu.isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal mengubah status menu");
        return;
      }
      onNotify(
        "success",
        menu.isActive
          ? `"${menu.name}" disembunyikan dari kasir`
          : `"${menu.name}" diaktifkan kembali`
      );
      await reloadMenus();
    } catch {
      onNotify("error", "Koneksi gagal saat mengubah status menu");
    }
  }

  async function confirmArchiveMenu() {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      const res = await fetch(`/api/menus/${archiveTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal mengarsipkan menu");
        return;
      }
      onNotify(
        "success",
        `Menu "${archiveTarget.name}" diarsipkan (riwayat order tetap aman)`
      );
      setArchiveTarget(null);
      await reloadMenus();
    } catch {
      onNotify("error", "Koneksi gagal saat mengarsipkan menu");
    } finally {
      setArchiving(false);
    }
  }

  async function restoreMenu(menu: Menu) {
    try {
      const res = await fetch(`/api/menus/${menu.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: false, isActive: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal memulihkan menu");
        return;
      }
      onNotify("success", `Menu "${menu.name}" dipulihkan dari arsip`);
      await reloadMenus();
    } catch {
      onNotify("error", "Koneksi gagal saat memulihkan menu");
    }
  }

  async function confirmDeleteMenu() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/menus/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menghapus menu");
        return;
      }
      onNotify("success", `Menu "${deleteTarget.name}" dihapus permanen`);
      setDeleteTarget(null);
      await reloadMenus();
    } catch {
      onNotify("error", "Koneksi gagal saat menghapus menu");
    } finally {
      setDeleting(false);
    }
  }

  const parsedFormPriceNum = Number(formPrice) || 0;

  return (
    <div className="space-y-5">
      {/* Custom Category Manager Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
              <Tag className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
              <span>Kategori Menu</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Tambahkan kategori sendiri (misal: Makanan, Minuman, Paket Hemat, Camilan).
            </p>
          </div>

          <form
            onSubmit={handleAddCategory}
            noValidate
            className="w-full sm:w-auto"
          >
            <div className="flex items-center gap-2">
              <label htmlFor="new-category-name" className="sr-only">
                Nama kategori baru
              </label>
              <div className="relative flex-1 sm:w-56">
                <input
                  id="new-category-name"
                  type="text"
                  maxLength={MAX_CATEGORY_NAME_LENGTH}
                  aria-invalid={Boolean(categoryError)}
                  value={newCategoryName}
                  onChange={(e) => {
                    setNewCategoryName(e.target.value);
                    if (categoryError) setCategoryError(null);
                  }}
                  placeholder="Kategori baru..."
                  className={`w-full min-h-[40px] rounded-lg border bg-white pl-3 pr-12 py-2 text-sm text-slate-900 placeholder:text-slate-500 ${
                    categoryError ? "border-red-600" : "border-slate-300"
                  }`}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono tabular-nums text-slate-400"
                >
                  {newCategoryName.length}/{MAX_CATEGORY_NAME_LENGTH}
                </span>
              </div>
              <button
                type="submit"
                disabled={addingCategory}
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 ${
                  addingCategory
                    ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                    : "bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                }`}
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Tambah</span>
              </button>
            </div>
            {categoryError && (
              <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                {categoryError}
              </p>
            )}
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => {
            const count = menus.filter(
              (m) => !m.isArchived && m.category === cat.slug
            ).length;
            const totalIncludingArchived = menus.filter(
              (m) => m.category === cat.slug
            ).length;
            const canDelete =
              totalIncludingArchived === 0 && categories.length > 1;
            return (
              <div
                key={cat.slug}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap"
              >
                <span>{cat.name}</span>
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  ({count})
                </span>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setDeleteCatTarget(cat)}
                    aria-label={`Hapus kategori ${cat.name}`}
                    className="ml-0.5 p-0.5 rounded text-slate-500 hover:text-red-700 hover:bg-red-50 transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Menu Header & Add Button */}
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold text-slate-900 text-lg">
            Daftar Menu &amp; Harga
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Atur harga, override harga ojol, buat menu paket, atau arsipkan menu lama tanpa merusak laporan.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Tambah Menu</span>
        </button>
      </div>

      {/* Filter & Sort Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="menus-filter-category" className="sr-only">
            Filter kategori menu
          </label>
          <select
            id="menus-filter-category"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white"
          >
            <option value="all">Semua Kategori</option>
            {categories.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>

          <label htmlFor="menus-filter-status" className="sr-only">
            Filter status menu
          </label>
          <select
            id="menus-filter-status"
            value={filterStatus}
            onChange={(e) =>
              setFilterStatus(e.target.value as MenuStatusFilter)
            }
            className="min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white"
          >
            <option value="all">Semua (Aktif &amp; Nonaktif)</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
            <option value="archived">
              Diarsipkan{archivedCount > 0 ? ` (${archivedCount})` : ""}
            </option>
          </select>

          <label htmlFor="menus-sort-by" className="sr-only">
            Urutkan menu
          </label>
          <select
            id="menus-sort-by"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as MenuSortOption)}
            className="min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white"
          >
            <option value="default">Urutkan: Default</option>
            <option value="name_asc">Nama: A → Z</option>
            <option value="name_desc">Nama: Z → A</option>
            <option value="price_asc">Harga: Termurah</option>
            <option value="price_desc">Harga: Termahal</option>
            {enableStock && <option value="stock_desc">Stok: Terbanyak</option>}
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 transition cursor-pointer whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>

        <div className="relative w-full lg:w-60">
          <Search
            className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="menus-search" className="sr-only">
            Cari nama menu
          </label>
          <input
            id="menus-search"
            type="text"
            maxLength={100}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama menu..."
            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white pl-9 pr-8 py-1.5 text-xs text-slate-900 placeholder:text-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Hapus pencarian menu"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Menu List */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {hasActiveFilter && filteredAndSortedMenus.length > 0 && (
          <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              {filterStatus === "archived"
                ? "Menampilkan menu yang diarsipkan. Klik Pulihkan untuk mengembalikannya ke daftar aktif."
                : "Mode filter/urut aktif — reset ke Default untuk mengubah urutan kartu di kasir."}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        )}

        {filteredAndSortedMenus.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="text-sm font-semibold text-slate-700">
              {filterStatus === "archived"
                ? "Belum ada menu yang diarsipkan"
                : "Tidak ada menu yang cocok dengan filter ini"}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card View (< md) */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredAndSortedMenus.map((menu, idx) => {
                const isBundle = (menu.bundleItems ?? []).length > 0;
                const overrideCount = Object.keys(menu.platformPrices ?? {}).length;
                return (
                  <div key={menu.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {menu.imageUrl && (
                          <img
                            src={menu.imageUrl}
                            alt={menu.name}
                            className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`font-bold text-sm break-words [overflow-wrap:anywhere] ${
                              menu.isArchived || !menu.isActive
                                ? "text-slate-500 line-through"
                                : "text-slate-900"
                            }`}
                          >
                            {menu.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            <span className="inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 whitespace-nowrap">
                              {getCategoryLabel(menu.category)}
                            </span>
                            {isBundle && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 whitespace-nowrap">
                                <Layers className="w-3 h-3" aria-hidden="true" />
                                Paket
                              </span>
                            )}
                            {(menu.variants ?? []).length > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-violet-50 text-violet-800 whitespace-nowrap">
                                {(menu.variants ?? []).length} varian
                              </span>
                            )}
                            {enableOjol && overrideCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 whitespace-nowrap">
                                <Bike className="w-3 h-3" aria-hidden="true" />
                                {overrideCount} harga ojol
                              </span>
                            )}
                            {enableStock && !isBundle && menu.trackStock && (
                              <span className="inline-flex items-center text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 whitespace-nowrap">
                                Stok: {menu.stock}
                              </span>
                            )}
                          </div>
                          {isBundle && (
                            <p className="text-[11px] text-slate-600 mt-1">
                              Isi: {formatBundleSummary(menu.bundleItems)}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-base text-slate-900 tabular-nums">
                          {(menu.variants ?? []).length > 0 ? "Mulai " : ""}
                          {formatRupiah(menu.price)}
                        </div>
                        {(menu.costPrice ?? 0) > 0 && (
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            HPP {formatRupiah(menu.costPrice ?? 0)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      {menu.isArchived ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-xs font-semibold">
                          Diarsipkan
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={menu.isActive}
                          onClick={() => toggleActive(menu)}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition flex items-center ${
                              menu.isActive
                                ? "bg-emerald-700 justify-end"
                                : "bg-slate-300 justify-start"
                            }`}
                            aria-hidden="true"
                          >
                            <span className="w-4 h-4 rounded-full bg-white block" />
                          </span>
                          <span>
                            {menu.isActive ? "Aktif di Kasir" : "Disembunyikan"}
                          </span>
                        </button>
                      )}

                      <div className="flex items-center gap-1.5 shrink-0">
                        {menu.isArchived ? (
                          <>
                            <button
                              type="button"
                              onClick={() => restoreMenu(menu)}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Pulihkan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(menu)}
                              aria-label={`Hapus permanen menu ${menu.name}`}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </>
                        ) : (
                          <>
                            {canReorder && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0 || reordering}
                                  onClick={() => moveMenu(idx, -1)}
                                  aria-label={`Geser ${menu.name} ke atas`}
                                  className={`min-h-[38px] min-w-[34px] flex items-center justify-center rounded-lg border text-xs transition ${
                                    idx === 0 || reordering
                                      ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 cursor-pointer"
                                  }`}
                                >
                                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    idx === filteredAndSortedMenus.length - 1 ||
                                    reordering
                                  }
                                  onClick={() => moveMenu(idx, 1)}
                                  aria-label={`Geser ${menu.name} ke bawah`}
                                  className={`min-h-[38px] min-w-[34px] flex items-center justify-center rounded-lg border text-xs transition ${
                                    idx === filteredAndSortedMenus.length - 1 ||
                                    reordering
                                      ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 cursor-pointer"
                                  }`}
                                >
                                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(menu)}
                              aria-label={`Edit menu ${menu.name}`}
                              className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(menu)}
                              aria-label={`Arsipkan menu ${menu.name}`}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 cursor-pointer"
                            >
                              <Archive className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(menu)}
                              aria-label={`Hapus permanen menu ${menu.name}`}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-left text-xs font-semibold text-slate-600 border-b border-slate-200">
                    {canReorder && (
                      <th className="pl-4 pr-2 py-3 w-24">Urutan</th>
                    )}
                    <th className="px-5 py-3">Nama Menu</th>
                    <th className="px-5 py-3">Kategori</th>
                    <th className="px-5 py-3 text-right">Harga</th>
                    {enableStock && (
                      <th className="px-5 py-3 text-center">Stok / Paket</th>
                    )}
                    <th className="px-5 py-3 text-center">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAndSortedMenus.map((menu, idx) => {
                    const isBundle = (menu.bundleItems ?? []).length > 0;
                    const overrideCount = Object.keys(
                      menu.platformPrices ?? {}
                    ).length;
                    const isDragging = draggingId === menu.id;
                    const isDragOver =
                      dragOverId === menu.id && draggingId !== menu.id;

                    return (
                      <tr
                        key={menu.id}
                        draggable={canReorder}
                        onDragStart={() => setDraggingId(menu.id)}
                        onDragOver={(e) => {
                          if (!canReorder) return;
                          e.preventDefault();
                          setDragOverId(menu.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverId === menu.id) setDragOverId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropOnMenu(menu.id);
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverId(null);
                        }}
                        className={`transition ${
                          isDragging
                            ? "opacity-50 bg-blue-50"
                            : isDragOver
                            ? "bg-blue-50/70 outline-2 outline-blue-700 -outline-offset-2"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        {canReorder && (
                          <td className="pl-4 pr-2 py-3.5 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <span
                                title="Tarik untuk memindahkan urutan"
                                className="p-1 text-slate-500 cursor-grab active:cursor-grabbing"
                              >
                                <GripVertical className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <button
                                type="button"
                                disabled={idx === 0 || reordering}
                                onClick={() => moveMenu(idx, -1)}
                                aria-label={`Geser ${menu.name} ke atas`}
                                className={`w-7 h-7 rounded-md border flex items-center justify-center transition ${
                                  idx === 0 || reordering
                                    ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                                }`}
                              >
                                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  idx === filteredAndSortedMenus.length - 1 ||
                                  reordering
                                }
                                onClick={() => moveMenu(idx, 1)}
                                aria-label={`Geser ${menu.name} ke bawah`}
                                className={`w-7 h-7 rounded-md border flex items-center justify-center transition ${
                                  idx === filteredAndSortedMenus.length - 1 ||
                                  reordering
                                    ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                                }`}
                              >
                                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        )}

                        <td className="px-5 py-3.5 max-w-[300px]">
                          <div className="flex items-center gap-2.5">
                            {menu.imageUrl && (
                              <img
                                src={menu.imageUrl}
                                alt={menu.name}
                                className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`font-semibold break-words [overflow-wrap:anywhere] ${
                                    menu.isArchived || !menu.isActive
                                      ? "text-slate-500 line-through"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {menu.name}
                                </span>
                                {isBundle && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 whitespace-nowrap">
                                    <Layers className="w-3 h-3" aria-hidden="true" />
                                    Paket
                                  </span>
                                )}
                                {(menu.variants ?? []).length > 0 && (
                                  <span className="inline-flex items-center text-[11px] font-bold px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 whitespace-nowrap">
                                    {(menu.variants ?? []).length} varian
                                  </span>
                                )}
                              </div>
                              {isBundle && (
                                <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                                  {formatBundleSummary(menu.bundleItems)}
                                </p>
                              )}
                              {(menu.variants ?? []).length > 0 && (
                                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                  {(menu.variants ?? []).map((v) => v.name).join(" · ")}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-3.5">
                          <span className="inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 whitespace-nowrap">
                            {getCategoryLabel(menu.category)}
                          </span>
                        </td>

                        <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                          <div className="font-bold text-slate-900">
                            {(menu.variants ?? []).length > 0 ? (
                              <span className="text-[11px] font-sans font-normal text-slate-500 mr-1">
                                Mulai
                              </span>
                            ) : null}
                            {formatRupiah(menu.price)}
                          </div>
                          {(menu.costPrice ?? 0) > 0 && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              HPP {formatRupiah(menu.costPrice ?? 0)}
                            </div>
                          )}
                          {enableOjol && overrideCount > 0 && (
                            <div className="text-[11px] font-sans font-semibold text-amber-800 mt-0.5">
                              {overrideCount} harga ojol khusus
                            </div>
                          )}
                        </td>

                        {enableStock && (
                          <td className="px-5 py-3.5 text-center">
                            {isBundle ? (
                              <span className="inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-900 whitespace-nowrap">
                                Ikut komponen
                              </span>
                            ) : menu.trackStock ? (
                              <span className="inline-flex items-center text-xs font-mono font-semibold px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-900 whitespace-nowrap">
                                Ya ({menu.stock})
                              </span>
                            ) : (
                              <span className="text-xs text-slate-600">Tidak</span>
                            )}
                          </td>
                        )}

                        <td className="px-5 py-3.5 text-center">
                          {menu.isArchived ? (
                            <span className="inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-200 text-slate-700 whitespace-nowrap">
                              Diarsipkan
                            </span>
                          ) : (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={menu.isActive}
                              aria-label={`${
                                menu.isActive ? "Nonaktifkan" : "Aktifkan"
                              } menu ${menu.name}`}
                              onClick={() => toggleActive(menu)}
                              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                            >
                              <span
                                className={`w-9 h-5 rounded-full p-0.5 transition flex items-center ${
                                  menu.isActive
                                    ? "bg-emerald-700 justify-end"
                                    : "bg-slate-300 justify-start"
                                }`}
                                aria-hidden="true"
                              >
                                <span className="w-4 h-4 rounded-full bg-white block" />
                              </span>
                              <span>{menu.isActive ? "Aktif" : "Nonaktif"}</span>
                            </button>
                          )}
                        </td>

                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {menu.isArchived ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => restoreMenu(menu)}
                                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Pulihkan</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(menu)}
                                  aria-label={`Hapus permanen menu ${menu.name}`}
                                  title="Hapus permanen"
                                  className="w-9 h-9 rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-300 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(menu)}
                                  aria-label={`Edit menu ${menu.name}`}
                                  title="Edit menu, harga ojol, & paket"
                                  className="w-9 h-9 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-700 flex items-center justify-center cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setArchiveTarget(menu)}
                                  aria-label={`Arsipkan menu ${menu.name}`}
                                  title="Arsipkan menu"
                                  className="w-9 h-9 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 flex items-center justify-center cursor-pointer"
                                >
                                  <Archive className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(menu)}
                                  aria-label={`Hapus permanen menu ${menu.name}`}
                                  title="Hapus permanen"
                                  className="w-9 h-9 rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-300 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Unified Add / Edit Menu Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
          onClick={() => {
            if (!saving) setFormOpen(false);
          }}
          role="presentation"
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby={formModalTitleId}
            onSubmit={handleSubmitMenu}
            noValidate
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-xl shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <h2
                id={formModalTitleId}
                className="font-bold text-slate-900 text-base"
              >
                {editingMenu ? `Edit Menu — ${editingMenu.name}` : "Tambah Menu Baru"}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setFormOpen(false)}
                aria-label="Tutup form menu"
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="menu-form-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nama Menu
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {formName.length}/{MAX_MENU_NAME_LENGTH}
                    </span>
                  </div>
                  <input
                    id="menu-form-name"
                    type="text"
                    maxLength={MAX_MENU_NAME_LENGTH}
                    aria-invalid={Boolean(formErrors.name)}
                    value={formName}
                    onChange={(e) => {
                      setFormName(e.target.value);
                      if (formErrors.name) {
                        setFormErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    placeholder="Contoh: Paket Ayam Bakar + Nasi + Es Teh"
                    className={`w-full min-h-[40px] rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 ${
                      formErrors.name ? "border-red-600" : "border-slate-300"
                    }`}
                  />
                  {formErrors.name && (
                    <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                      {formErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="menu-form-category"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Kategori
                  </label>
                  <select
                    id="menu-form-category"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
                  >
                    {categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="menu-form-price"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    {formHasVariants
                      ? "Harga Dasar (Otomatis Terendah)"
                      : "Harga Warung (Rp)"}
                  </label>
                  <input
                    id="menu-form-price"
                    type="text"
                    inputMode="numeric"
                    disabled={formHasVariants}
                    aria-invalid={Boolean(formErrors.price)}
                    value={
                      formHasVariants
                        ? (() => {
                            const nums = formVariants
                              .map((v) => Number(v.price))
                              .filter((n) => Number.isFinite(n) && n > 0);
                            return nums.length > 0 ? String(Math.min(...nums)) : "0";
                          })()
                        : formPrice
                    }
                    onChange={(e) => {
                      setFormPrice(sanitizeDigits(e.target.value));
                      if (formErrors.price) {
                        setFormErrors((prev) => ({ ...prev, price: undefined }));
                      }
                    }}
                    placeholder="15000"
                    className={`w-full min-h-[40px] rounded-lg border px-3 py-2 text-sm font-mono font-bold text-slate-900 placeholder:text-slate-500 tabular-nums disabled:bg-slate-100 disabled:text-slate-500 ${
                      formErrors.price ? "border-red-600" : "border-slate-300"
                    }`}
                  />
                  {formErrors.price && (
                    <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                      {formErrors.price}
                    </p>
                  )}
                </div>
              </div>

              {/* HPP / Harga Modal (Admin-only, opsional) */}
              {!formHasVariants && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="menu-form-cost-price"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Harga Modal / HPP (Rp){" "}
                      <span className="font-normal text-slate-500">· opsional</span>
                    </label>
                    {(() => {
                      const p = Number(formPrice);
                      const c = Number(formCostPrice);
                      if (p > 0 && c > 0) {
                        const profit = p - c;
                        const pct = Math.round((profit / p) * 100);
                        return (
                          <span
                            className={`text-[11px] font-mono font-semibold tabular-nums ${
                              profit >= 0 ? "text-emerald-700" : "text-red-700"
                            }`}
                          >
                            Laba {formatRupiah(profit)} ({pct}%)
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="menu-form-cost-price"
                      type="text"
                      inputMode="numeric"
                      aria-invalid={Boolean(formErrors.costPrice)}
                      value={formCostPrice}
                      onChange={(e) => {
                        setFormCostPrice(sanitizeDigits(e.target.value));
                        if (formErrors.costPrice) {
                          setFormErrors((prev) => ({ ...prev, costPrice: undefined }));
                        }
                      }}
                      placeholder="0 (hanya terlihat oleh Admin)"
                      className={`flex-1 min-h-[40px] rounded-lg border px-3 py-2 text-sm font-mono font-semibold text-slate-900 placeholder:text-slate-400 tabular-nums ${
                        formErrors.costPrice ? "border-red-600" : "border-slate-300"
                      }`}
                    />
                    {formIsBundle && formBundleItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const sum = formBundleItems.reduce((acc, bi) => {
                            const comp = menus.find((m) => m.id === bi.menuId);
                            return acc + (comp?.costPrice ?? 0) * bi.quantity;
                          }, 0);
                          setFormCostPrice(sum > 0 ? String(sum) : "");
                        }}
                        className="min-h-[40px] px-3 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-800 whitespace-nowrap cursor-pointer"
                      >
                        Hitung dari Paket
                      </button>
                    )}
                  </div>
                  {formErrors.costPrice && (
                    <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                      {formErrors.costPrice}
                    </p>
                  )}
                </div>
              )}

              {/* Varian Menu (Ukuran / Suhu / Rasa) */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-violet-700" aria-hidden="true" />
                      <span>Varian Menu (Ukuran / Suhu / Rasa)</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Aktifkan jika menu punya pilihan harga seperti Regular / Large atau Es / Panas.
                    </p>
                  </div>
                  <input
                    id="menu-form-has-variants"
                    type="checkbox"
                    checked={formHasVariants}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormHasVariants(checked);
                      if (checked && formVariants.length === 0) {
                        setFormVariants([
                          {
                            name: "Regular",
                            price: formPrice || "",
                            costPrice: formCostPrice || "",
                          },
                          { name: "Large", price: "", costPrice: "" },
                        ]);
                      }
                      if (formErrors.variants) {
                        setFormErrors((prev) => ({ ...prev, variants: undefined }));
                      }
                    }}
                    className="w-4 h-4 accent-violet-700 mt-0.5 cursor-pointer"
                  />
                </div>

                {formHasVariants && (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-[1fr_105px_100px_32px] gap-2 text-[11px] font-semibold text-slate-600 px-0.5">
                      <span>Nama Varian</span>
                      <span>Harga (Rp)</span>
                      <span>HPP (Opsional)</span>
                      <span />
                    </div>
                    {formVariants.map((v, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-[1fr_105px_100px_32px] gap-2 items-center"
                      >
                        <input
                          type="text"
                          value={v.name}
                          maxLength={40}
                          placeholder="cth: Regular"
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, name: val } : row
                              )
                            );
                          }}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={v.price}
                          placeholder="15000"
                          onChange={(e) => {
                            const val = sanitizeDigits(e.target.value);
                            setFormVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, price: val } : row
                              )
                            );
                          }}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 tabular-nums"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={v.costPrice}
                          placeholder="0"
                          onChange={(e) => {
                            const val = sanitizeDigits(e.target.value);
                            setFormVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, costPrice: val } : row
                              )
                            );
                          }}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-800 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFormVariants((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          aria-label={`Hapus varian ${v.name || idx + 1}`}
                          className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 text-slate-500 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {formVariants.length < 10 && (
                      <button
                        type="button"
                        onClick={() =>
                          setFormVariants((prev) => [
                            ...prev,
                            { name: "", price: "", costPrice: "" },
                          ])
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:text-violet-900 pt-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Tambah Varian</span>
                      </button>
                    )}
                    {formErrors.variants && (
                      <p role="alert" className="text-xs font-medium text-red-700">
                        {formErrors.variants}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Menu Photo */}
              <div className="flex flex-wrap items-center gap-3">
                {formImageUrl ? (
                  <img
                    src={formImageUrl}
                    alt="Preview foto menu"
                    className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
                    <ImagePlus className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer transition">
                      <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{formImageUrl ? "Ganti Foto" : "Upload Foto Menu"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleMenuImageFile}
                        className="sr-only"
                      />
                    </label>
                    {formImageUrl && (
                      <button
                        type="button"
                        onClick={() => setFormImageUrl("")}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 cursor-pointer transition"
                      >
                        Hapus Foto
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Opsional — tampil sebagai latar kartu menu di layar kasir.
                  </p>
                </div>
              </div>

              {/* Bundle / Paket Toggle & Component Picker */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
                      <span>Menu Paket (Combo)</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {enableStock
                        ? "Saat paket terjual, stok tiap menu komponen otomatis ikut terpotong (dan kembali saat dibatalkan)."
                        : "Gabungkan beberapa menu menjadi satu paket dengan harga sendiri."}
                    </p>
                  </div>
                  <input
                    id="menu-form-is-bundle"
                    type="checkbox"
                    checked={formIsBundle}
                    onChange={(e) => {
                      setFormIsBundle(e.target.checked);
                      if (e.target.checked) setFormTrackStock(false);
                      if (formErrors.bundle) {
                        setFormErrors((prev) => ({ ...prev, bundle: undefined }));
                      }
                    }}
                    className="w-4 h-4 accent-indigo-700 mt-0.5 cursor-pointer"
                  />
                </div>

                {formIsBundle ? (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200">
                    <div className="flex gap-2">
                      <select
                        aria-label="Pilih menu komponen paket"
                        value={bundlePickId}
                        onChange={(e) => setBundlePickId(e.target.value)}
                        className="flex-1 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                      >
                        <option value="">+ Pilih menu komponen...</option>
                        {componentCandidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {enableStock && c.trackStock ? ` (Stok: ${c.stock})` : ""}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!bundlePickId}
                        onClick={addBundleComponent}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        Tambah
                      </button>
                    </div>

                    {formBundleItems.length > 0 && (
                      <div className="space-y-1.5">
                        {formBundleItems.map((bi) => {
                          const comp = menuById.get(bi.menuId);
                          return (
                            <div
                              key={bi.menuId}
                              className="flex items-center justify-between gap-2 bg-white rounded-lg border border-slate-200 px-3 py-2 text-xs"
                            >
                              <span className="font-semibold text-slate-900 truncate">
                                {comp?.name ?? `Menu #${bi.menuId}`}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  aria-label={`Jumlah ${comp?.name ?? "komponen"}`}
                                  value={String(bi.quantity)}
                                  onChange={(e) => {
                                    const num = Math.max(
                                      1,
                                      Math.min(50, Number(sanitizeDigits(e.target.value, 2)) || 1)
                                    );
                                    setFormBundleItems((prev) =>
                                      prev.map((x) =>
                                        x.menuId === bi.menuId
                                          ? { ...x, quantity: num }
                                          : x
                                      )
                                    );
                                  }}
                                  className="w-14 min-h-[32px] rounded border border-slate-300 px-2 py-1 text-center font-mono font-bold text-slate-900"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormBundleItems((prev) =>
                                      prev.filter((x) => x.menuId !== bi.menuId)
                                    )
                                  }
                                  aria-label={`Hapus ${comp?.name ?? "komponen"} dari paket`}
                                  className="p-1 rounded text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {formErrors.bundle && (
                      <p role="alert" className="text-xs font-medium text-red-700">
                        {formErrors.bundle}
                      </p>
                    )}
                  </div>
                ) : enableStock ? (
                  <div className="pt-2 border-t border-slate-200 space-y-2.5">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formTrackStock}
                        onChange={(e) => setFormTrackStock(e.target.checked)}
                        className="w-4 h-4 accent-blue-700 rounded"
                      />
                      <span>Hitung sisa stok untuk menu ini</span>
                    </label>
                    {!editingMenu && formTrackStock && (
                      <div className="max-w-[180px]">
                        <label
                          htmlFor="menu-form-stock"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Stok Awal
                        </label>
                        <input
                          id="menu-form-stock"
                          type="text"
                          inputMode="numeric"
                          value={formStock}
                          onChange={(e) =>
                            setFormStock(sanitizeDigits(e.target.value, 5))
                          }
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono font-bold text-slate-900 tabular-nums"
                        />
                        {formErrors.stock && (
                          <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                            {formErrors.stock}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Per-menu Ojol Price Overrides */}
              {activePlatforms.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Bike className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                      <span>Override Harga Ojol (Opsional)</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Kosongkan untuk memakai markup otomatis platform. Isi nominal khusus jika harga menu ini di aplikasi ojol berbeda.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activePlatforms.map((p) => {
                      const autoPrice = computeChannelPrice(
                        parsedFormPriceNum,
                        p.markupPct ?? 0
                      );
                      return (
                        <div key={p.slug}>
                          <label
                            htmlFor={`override-price-${p.slug}`}
                            className="block text-[11px] font-semibold text-slate-700 mb-1"
                          >
                            {p.name}{" "}
                            <span className="font-normal text-slate-500">
                              (otomatis: {formatRupiah(autoPrice)})
                            </span>
                          </label>
                          <input
                            id={`override-price-${p.slug}`}
                            type="text"
                            inputMode="numeric"
                            value={formPlatformPrices[p.slug] ?? ""}
                            onChange={(e) => {
                              const cleaned = sanitizeDigits(e.target.value);
                              setFormPlatformPrices((prev) => ({
                                ...prev,
                                [p.slug]: cleaned,
                              }));
                            }}
                            placeholder={`Otomatis (${autoPrice})`}
                            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 tabular-nums"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold transition ${
                  saving
                    ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                    : "bg-blue-700 hover:bg-blue-800 text-white cursor-pointer"
                }`}
              >
                {saving
                  ? "Menyimpan..."
                  : editingMenu
                  ? "Simpan Perubahan"
                  : "Simpan Menu"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive Menu Confirmation Modal */}
      <ConfirmModal
        open={archiveTarget !== null}
        title={archiveTarget ? `Arsipkan menu "${archiveTarget.name}"?` : ""}
        description="Menu yang diarsipkan akan disembunyikan dari layar kasir dan daftar aktif, tetapi riwayat pesanan & laporan tetap aman. Bisa dipulihkan kapan saja lewat filter Diarsipkan."
        confirmLabel="Ya, Arsipkan"
        tone="primary"
        loading={archiving}
        onClose={() => setArchiveTarget(null)}
        onConfirm={confirmArchiveMenu}
      />

      {/* Permanent Delete Menu Confirmation Modal */}
      <ConfirmModal
        open={deleteTarget !== null}
        title={deleteTarget ? `Hapus permanen "${deleteTarget.name}"?` : ""}
        description="Menu akan dihapus dari daftar secara permanen dan tidak dapat dipulihkan. Jika menu sudah pernah terjual dan hanya ingin disembunyikan, disarankan pakai Arsipkan."
        confirmLabel="Ya, Hapus Permanen"
        tone="danger"
        loading={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteMenu}
      />

      {/* Delete Category Confirmation Modal */}
      <ConfirmModal
        open={deleteCatTarget !== null}
        title={
          deleteCatTarget ? `Hapus kategori "${deleteCatTarget.name}"?` : ""
        }
        description="Kategori ini belum dipakai oleh menu mana pun dan dapat dihapus permanen."
        confirmLabel="Ya, Hapus Kategori"
        tone="danger"
        loading={deletingCategory}
        onClose={() => setDeleteCatTarget(null)}
        onConfirm={confirmDeleteCategory}
      />
    </div>
  );
}
