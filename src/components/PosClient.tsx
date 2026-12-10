"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Printer,
  LogOut,
  History,
  LayoutDashboard,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Bike,
  Wallet,
  Lock,
  Wifi,
  WifiOff,
  CloudUpload,
} from "lucide-react";
import {
  CATEGORY_LABELS,
  formatDateTimeWIB,
  formatRupiah,
  formatTimeWIB,
} from "@/lib/format";
import {
  computeCommission,
  getMenuChannelPrice,
  paymentLabel,
} from "@/lib/channels";
import { isShiftStale } from "@/lib/shifts";
import {
  enqueueOfflineOrder,
  listOfflineOrders,
  removeOfflineOrder,
} from "@/lib/offline-queue";
import type {
  CategoryItem,
  CreateOrderInput,
  Menu,
  MenuVariant,
  Order,
  PaymentMethod,
  SessionUser,
  Shift,
  StoreSettings,
} from "@/lib/types";
import { ReceiptModal } from "./ReceiptModal";
import { ItemNoteModal } from "./ItemNoteModal";
import { PaymentModal } from "./PaymentModal";
import { OpenShiftModal } from "./shift/OpenShiftModal";
import { CashMovementModal } from "./shift/CashMovementModal";
import { CloseShiftModal } from "./shift/CloseShiftModal";
import { ShiftReportModal } from "./shift/ShiftReportModal";
import { BrandLogo } from "./BrandLogo";
import { DemoBanner } from "./DemoBanner";

interface PosClientProps {
  user: SessionUser;
  initialMenus: Menu[];
  initialOrders: Order[];
  initialCategories: CategoryItem[];
  initialActiveShift: Shift | null;
  initialLastClosedShift: Shift | null;
  settings: StoreSettings;
}

interface CartEntry {
  key: string;
  menu: Menu;
  variant?: MenuVariant;
  quantity: number;
}

function makeCartKey(menuId: number, variantName?: string): string {
  return variantName ? `${menuId}::${variantName}` : String(menuId);
}

function parseCartKey(key: string): { menuId: number; variantName?: string } {
  const sepIdx = key.indexOf("::");
  if (sepIdx === -1) return { menuId: Number(key) };
  return {
    menuId: Number(key.slice(0, sepIdx)),
    variantName: key.slice(sepIdx + 2) || undefined,
  };
}

type DiningMode = "dine_in" | "takeaway";

interface ItemNoteState {
  chips: string[];
  custom: string;
}

interface DraftSnapshot {
  cart: Record<string, number>;
  diningMode: DiningMode;
  selectedChips: string[];
  tableNumber?: string;
  itemNotes?: Record<string, ItemNoteState>;
  customerName: string;
  notes: string;
  paymentMethod: PaymentMethod;
  cashInput: string;
}

function formatItemNoteText(note?: ItemNoteState): string {
  if (!note) return "";
  const parts = [...note.chips];
  if (note.custom.trim()) parts.push(note.custom.trim());
  return parts.join(", ");
}

const DRAFT_STORAGE_KEY = "warung_pos_draft_v1";

const DEFAULT_QUICK_NOTE_CHIPS = [
  "Pedas",
  "Tidak Pedas",
  "Pisah Kuah/Sambal",
  "Kurangi Es",
];

const HISTORY_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function getMenuTag(
  menu: Menu,
  categoryMap: Record<string, string>
): { label: string; className: string } {
  const customLabel = (
    categoryMap[menu.category] ||
    CATEGORY_LABELS[menu.category] ||
    menu.category
  ).toUpperCase();

  if (menu.category === "makanan") {
    return {
      label: customLabel,
      className: "bg-blue-100 text-blue-900 border-blue-200",
    };
  }
  if (menu.category === "nasi") {
    return {
      label: customLabel,
      className: "bg-emerald-100 text-emerald-900 border-emerald-200",
    };
  }
  if (menu.category === "minuman") {
    return {
      label: customLabel,
      className: "bg-sky-100 text-sky-900 border-sky-200",
    };
  }
  if (menu.category === "snack") {
    return {
      label: customLabel,
      className: "bg-amber-100 text-amber-900 border-amber-300",
    };
  }
  return {
    label: customLabel,
    className: "bg-slate-200 text-slate-800 border-slate-300",
  };
}

function getQuickCashOptions(total: number): number[] {
  if (total <= 0) return [20000, 50000, 100000];
  const candidates = new Set<number>();
  const round5k = Math.ceil(total / 5000) * 5000;
  const round10k = Math.ceil(total / 10000) * 10000;
  const round50k = Math.ceil(total / 50000) * 50000;

  if (round5k > total) candidates.add(round5k);
  if (round10k > total) candidates.add(round10k);
  for (const bill of [20000, 50000, 100000, 150000, 200000]) {
    if (bill > total) candidates.add(bill);
  }
  if (round50k > total) candidates.add(round50k);

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 3);
}

export function PosClient({
  user,
  initialMenus,
  initialOrders,
  initialCategories,
  initialActiveShift,
  initialLastClosedShift,
  settings,
}: PosClientProps) {
  const [activeTab, setActiveTab] = useState<"order" | "history">("order");
  const [menus, setMenus] = useState<Menu[]>(initialMenus);
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [categoryList, setCategoryList] =
    useState<CategoryItem[]>(initialCategories);
  const [activeShift, setActiveShift] = useState<Shift | null>(
    initialActiveShift
  );
  const [lastClosedShift, setLastClosedShift] = useState<Shift | null>(
    initialLastClosedShift
  );
  const [showCashModal, setShowCashModal] = useState(false);
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [forceCloseMode, setForceCloseMode] = useState(false);
  const [closedShiftReport, setClosedShiftReport] = useState<Shift | null>(
    null
  );
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Cart & Warung Order state
  const [cart, setCart] = useState<Record<string, number>>({});
  const [diningMode, setDiningMode] = useState<DiningMode>("dine_in");
  const [quickNotes, setQuickNotes] = useState<string[]>(
    settings.quickNotes && settings.quickNotes.length > 0
      ? settings.quickNotes
      : DEFAULT_QUICK_NOTE_CHIPS
  );
  const [savingQuickNotes, setSavingQuickNotes] = useState(false);
  const [selectedChips, setSelectedChips] = useState<string[]>([]);
  const [tableNumber, setTableNumber] = useState("");
  const [itemNotes, setItemNotes] = useState<Record<string, ItemNoteState>>({});
  const [noteModalTarget, setNoteModalTarget] = useState<{
    key: string;
    label: string;
  } | null>(null);
  const [variantPickerMenu, setVariantPickerMenu] = useState<Menu | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [notes, setNotes] = useState("");
  const [showExtraFields, setShowExtraFields] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const shiftEnabled = settings.enableShift !== false;
  const stockEnabled = settings.enableStock !== false;
  const ojolEnabled = settings.enableOjol !== false;

  const platforms = useMemo(
    () =>
      ojolEnabled
        ? (settings.platforms ?? []).filter((p) => p.isActive !== false)
        : [],
    [settings.platforms, ojolEnabled]
  );
  const menuById = useMemo(
    () => new Map(menus.map((m) => [m.id, m])),
    [menus]
  );

  function getEffectiveStock(menu: Menu): { tracked: boolean; stock: number } {
    if (!stockEnabled) {
      return { tracked: false, stock: 0 };
    }
    const bundleItems = menu.bundleItems ?? [];
    if (bundleItems.length > 0) {
      let minAvailable = Infinity;
      let anyTracked = false;
      for (const bi of bundleItems) {
        const comp = menuById.get(bi.menuId);
        if (comp && comp.trackStock) {
          anyTracked = true;
          minAvailable = Math.min(
            minAvailable,
            Math.floor(comp.stock / Math.max(1, bi.quantity))
          );
        }
      }
      return anyTracked
        ? { tracked: true, stock: Math.max(0, minAvailable) }
        : { tracked: false, stock: 0 };
    }
    return { tracked: menu.trackStock, stock: menu.stock };
  }

  function formatBundleSummary(menu: Menu): string | null {
    const items = menu.bundleItems ?? [];
    if (items.length === 0) return null;
    const parts = items
      .map((bi) => {
        const comp = menuById.get(bi.menuId);
        if (!comp) return null;
        return bi.quantity > 1 ? `${bi.quantity}× ${comp.name}` : comp.name;
      })
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(" + ") : null;
  }
  const [channel, setChannel] = useState<string>("direct");
  const [externalRef, setExternalRef] = useState("");
  const [cashInput, setCashInput] = useState("");
  const [hydratedDraft, setHydratedDraft] = useState(false);

  // UI feedback
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const syncingRef = useRef(false);
  const [toast, setToast] = useState<{
    type: "error" | "success";
    message: string;
    undoSnapshot?: DraftSnapshot;
  } | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [receiptIsNew, setReceiptIsNew] = useState(false);
  const [cartVisible, setCartVisible] = useState(false);
  const [historyPageSize, setHistoryPageSize] = useState<number>(10);
  const [historyPage, setHistoryPage] = useState<number>(1);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const cartPanelRef = useRef<HTMLElement | null>(null);

  function showToast(
    type: "error" | "success",
    message: string,
    undoSnapshot?: DraftSnapshot
  ) {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ type, message, undoSnapshot });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, undoSnapshot ? 6000 : type === "error" ? 5000 : 3500);
  }

  function dismissToast() {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }

  // Restore draft from sessionStorage on mount
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DraftSnapshot>;
        if (parsed.cart && typeof parsed.cart === "object") {
          const validCart: Record<string, number> = {};
          for (const [keyStr, qty] of Object.entries(parsed.cart)) {
            const { menuId: id, variantName } = parseCartKey(keyStr);
            const menu = initialMenus.find((m) => m.id === id);
            if (menu && typeof qty === "number" && qty > 0) {
              const variants = menu.variants ?? [];
              if (variants.length > 0) {
                if (!variantName || !variants.some((v) => v.name === variantName)) {
                  continue;
                }
              }
              const clamped =
                stockEnabled && menu.trackStock
                  ? Math.min(qty, Math.max(0, menu.stock))
                  : qty;
              if (clamped > 0) validCart[makeCartKey(id, variantName)] = clamped;
            }
          }
          setCart(validCart);
        }
        if (parsed.diningMode === "dine_in" || parsed.diningMode === "takeaway") {
          setDiningMode(parsed.diningMode);
        }
        if (Array.isArray(parsed.selectedChips)) {
          setSelectedChips(parsed.selectedChips);
        }
        if (typeof parsed.customerName === "string") {
          setCustomerName(parsed.customerName);
          if (parsed.customerName.trim()) setShowExtraFields(true);
        }
        if (typeof parsed.notes === "string") {
          setNotes(parsed.notes);
          if (parsed.notes.trim()) setShowExtraFields(true);
        }
        if (parsed.paymentMethod === "cash" || parsed.paymentMethod === "qris") {
          setPaymentMethod(parsed.paymentMethod);
        }
        if (typeof parsed.cashInput === "string") {
          setCashInput(parsed.cashInput);
        }
      }
    } catch {
      // Ignore storage parsing errors
    } finally {
      setHydratedDraft(true);
    }
  }, [initialMenus]);

  // Save draft to sessionStorage whenever state changes
  useEffect(() => {
    if (!hydratedDraft) return;
    try {
      const draft: DraftSnapshot = {
        cart,
        diningMode,
        selectedChips,
        customerName,
        notes,
        paymentMethod,
        cashInput,
      };
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore quota errors
    }
  }, [
    hydratedDraft,
    cart,
    diningMode,
    selectedChips,
    customerName,
    notes,
    paymentMethod,
    cashInput,
  ]);

  // Clean up toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Keyboard shortcut: "/" focuses menu search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (receiptOrder) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        e.key === "/" &&
        activeTab === "order" &&
        tag !== "INPUT" &&
        tag !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, receiptOrder]);

  // Track whether #cart-panel is visible on mobile/tablet so sticky bar never duplicates it
  useEffect(() => {
    const el = cartPanelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setCartVisible(entry.isIntersecting);
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeTab]);

  async function syncOfflineOrders(silent = false) {
    if (syncingRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const queued = await listOfflineOrders(user.storeId);
    setPendingOfflineCount(queued.length);
    if (queued.length === 0) return;

    syncingRef.current = true;
    setSyncingOffline(true);
    let syncedCount = 0;
    let failedMsg: string | null = null;

    try {
      for (const item of queued) {
        try {
          const res = await fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(item.payload),
          });
          if (res.ok) {
            await removeOfflineOrder(item.localId);
            syncedCount += 1;
          } else {
            const d = await res.json().catch(() => ({}));
            failedMsg = d.error || "Sebagian pesanan offline gagal disinkronkan";
            break;
          }
        } catch {
          setIsOnline(false);
          break;
        }
      }

      const remaining = await listOfflineOrders(user.storeId);
      setPendingOfflineCount(remaining.length);

      if (syncedCount > 0) {
        showToast(
          "success",
          `${syncedCount} pesanan offline berhasil disinkronkan ke server`
        );
        await refreshData();
      } else if (failedMsg && !silent) {
        showToast("error", failedMsg);
      }
    } finally {
      syncingRef.current = false;
      setSyncingOffline(false);
    }
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    listOfflineOrders(user.storeId).then((list) => {
      setPendingOfflineCount(list.length);
      if (navigator.onLine && list.length > 0) {
        syncOfflineOrders(true);
      }
    });

    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineOrders(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshData() {
    setRefreshing(true);
    try {
      const [menusRes, ordersRes, catRes, shiftRes] = await Promise.all([
        fetch("/api/menus"),
        fetch("/api/orders"),
        fetch("/api/categories"),
        shiftEnabled ? fetch("/api/shifts") : Promise.resolve(null),
      ]);
      if (menusRes.ok) {
        const d = await menusRes.json();
        setMenus(d.menus);
      }
      if (ordersRes.ok) {
        const d = await ordersRes.json();
        setOrders(d.orders);
      }
      if (catRes.ok) {
        const d = await catRes.json();
        if (Array.isArray(d.categories)) setCategoryList(d.categories);
      }
      if (shiftRes && shiftRes.ok) {
        const d = await shiftRes.json();
        setActiveShift(d.activeShift ?? null);
        setLastClosedShift(d.lastClosedShift ?? null);
      }
    } catch {
      showToast("error", "Gagal menyegarkan data. Periksa koneksi jaringan.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  const categoryMap = useMemo(
    () => Object.fromEntries(categoryList.map((c) => [c.slug, c.name])),
    [categoryList]
  );

  const categories = useMemo(() => {
    const present = new Set(menus.map((m) => m.category));
    const list: Array<{ key: string; label: string }> = [
      { key: "all", label: "Semua" },
    ];
    const added = new Set<string>();
    for (const cat of categoryList) {
      if (present.has(cat.slug)) {
        list.push({ key: cat.slug, label: cat.name });
        added.add(cat.slug);
      }
    }
    for (const slug of present) {
      if (!added.has(slug)) {
        list.push({
          key: slug,
          label: CATEGORY_LABELS[slug] || slug,
        });
      }
    }
    return list;
  }, [menus, categoryList]);

  const filteredMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menus.filter((m) => {
      if (selectedCategory !== "all" && m.category !== selectedCategory) {
        return false;
      }
      if (q && !m.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menus, selectedCategory, searchQuery]);

  const cartEntries: CartEntry[] = useMemo(() => {
    const entries: CartEntry[] = [];
    for (const [key, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const { menuId, variantName } = parseCartKey(key);
      const menu = menus.find((m) => m.id === menuId);
      if (!menu) continue;
      const variant = variantName
        ? (menu.variants ?? []).find((v) => v.name === variantName)
        : undefined;
      entries.push({ key, menu, variant, quantity: qty });
    }
    return entries;
  }, [cart, menus]);

  const menuQtyInCart = useMemo(() => {
    const map = new Map<number, number>();
    for (const entry of cartEntries) {
      map.set(entry.menu.id, (map.get(entry.menu.id) ?? 0) + entry.quantity);
    }
    return map;
  }, [cartEntries]);

  const totalItems = useMemo(
    () => cartEntries.reduce((sum, e) => sum + e.quantity, 0),
    [cartEntries]
  );

  const activePlatform =
    channel !== "direct"
      ? platforms.find((p) => p.slug === channel) ?? null
      : null;
  const isPlatformOrder = activePlatform !== null;
  const activeMarkupPct = activePlatform?.markupPct ?? 0;

  const totalAmount = useMemo(
    () =>
      cartEntries.reduce(
        (sum, e) =>
          sum +
          getMenuChannelPrice(e.menu, channel, activeMarkupPct, e.variant?.price) *
            e.quantity,
        0
      ),
    [cartEntries, channel, activeMarkupPct]
  );

  const parsedCash = Number(cashInput.replace(/[^0-9]/g, "")) || 0;
  const effectivePaid =
    isPlatformOrder || paymentMethod === "qris" ? totalAmount : parsedCash;
  const changeAmount = effectivePaid - totalAmount;
  const quickCashOptions = useMemo(
    () => getQuickCashOptions(totalAmount),
    [totalAmount]
  );

  function handleMenuCardClick(menu: Menu) {
    if ((menu.variants ?? []).length > 0) {
      const eff = getEffectiveStock(menu);
      if (eff.tracked && eff.stock <= 0) {
        showToast("error", `Stok ${menu.name} sedang habis`);
        return;
      }
      setVariantPickerMenu(menu);
      return;
    }
    addToCart(menu);
  }

  function addToCart(menu: Menu, variant?: MenuVariant) {
    const key = makeCartKey(menu.id, variant?.name);
    const currentKeyQty = cart[key] ?? 0;
    const totalMenuQty = menuQtyInCart.get(menu.id) ?? 0;
    const eff = getEffectiveStock(menu);
    if (eff.tracked) {
      if (eff.stock <= 0) {
        showToast("error", `Stok ${menu.name} sedang habis`);
        return;
      }
      if (totalMenuQty >= eff.stock) {
        showToast(
          "error",
          `Maksimal stok ${menu.name} tersedia: ${eff.stock} porsi`
        );
        return;
      }
    }
    setCart((prev) => ({ ...prev, [key]: currentKeyQty + 1 }));
  }

  function updateCartQty(entry: CartEntry, delta: number) {
    const currentQty = cart[entry.key] ?? 0;
    const nextQty = currentQty + delta;
    if (nextQty <= 0) {
      setCart((prev) => {
        const copy = { ...prev };
        delete copy[entry.key];
        return copy;
      });
      return;
    }
    const totalMenuQty = menuQtyInCart.get(entry.menu.id) ?? 0;
    const eff = getEffectiveStock(entry.menu);
    if (delta > 0 && eff.tracked && totalMenuQty + delta > eff.stock) {
      showToast(
        "error",
        `Stok ${entry.menu.name} tersisa ${eff.stock} porsi`
      );
      return;
    }
    setCart((prev) => ({ ...prev, [entry.key]: nextQty }));
  }

  async function persistQuickNotes(nextNotes: string[]) {
    setSavingQuickNotes(true);
    try {
      const res = await fetch("/api/settings/quick-notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickNotes: nextNotes }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal menyimpan catatan cepat");
        return;
      }
      setQuickNotes(data.quickNotes);
    } catch {
      showToast("error", "Koneksi gagal saat menyimpan catatan cepat");
    } finally {
      setSavingQuickNotes(false);
    }
  }

  function resetDraftState() {
    setCart({});
    setDiningMode("dine_in");
    setSelectedChips([]);
    setTableNumber("");
    setItemNotes({});
    setCustomerName("");
    setNotes("");
    setShowExtraFields(false);
    setCashInput("");
    setExternalRef("");
    setShowPaymentModal(false);
  }

  function handleClearCartWithUndo() {
    if (cartEntries.length === 0) return;
    const snapshot: DraftSnapshot = {
      cart: { ...cart },
      diningMode,
      selectedChips: [...selectedChips],
      tableNumber,
      itemNotes: { ...itemNotes },
      customerName,
      notes,
      paymentMethod,
      cashInput,
    };
    resetDraftState();
    showToast("success", "Keranjang dikosongkan", snapshot);
  }

  function restoreSnapshot(snapshot: DraftSnapshot) {
    setCart(snapshot.cart);
    setDiningMode(snapshot.diningMode);
    setSelectedChips(snapshot.selectedChips);
    setTableNumber(snapshot.tableNumber ?? "");
    setItemNotes(snapshot.itemNotes ?? {});
    setCustomerName(snapshot.customerName);
    setNotes(snapshot.notes);
    setPaymentMethod(snapshot.paymentMethod);
    setCashInput(snapshot.cashInput);
    if (snapshot.notes.trim()) {
      setShowExtraFields(true);
    }
    dismissToast();
  }

  function composeOrderNotes(): string {
    const parts: string[] = [];
    parts.push(
      isPlatformOrder || diningMode === "takeaway" ? "Bungkus" : "Makan Sini"
    );
    if (selectedChips.length > 0) {
      parts.push(selectedChips.join(", "));
    }
    if (notes.trim()) {
      parts.push(notes.trim());
    }
    return parts.join(" • ");
  }

  async function handleCheckout(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (cartEntries.length === 0) {
      showToast("error", "Pilih minimal 1 menu terlebih dahulu");
      return;
    }
    if (isPlatformOrder && !externalRef.trim()) {
      showToast("error", "Kode order ojol wajib diisi terlebih dahulu");
      return;
    }
    if (!isPlatformOrder && paymentMethod === "cash" && parsedCash < totalAmount) {
      showToast("error", "Nominal uang tunai kurang dari total pesanan");
      return;
    }

    setSubmitting(true);
    const trimmedName = customerName.trim();
    const trimmedTable = tableNumber.trim();
    const resolvedCustomerName =
      !isPlatformOrder && diningMode === "dine_in" && trimmedTable
        ? trimmedName
          ? `Meja ${trimmedTable} · ${trimmedName}`
          : `Meja ${trimmedTable}`
        : trimmedName;

    const orderPayload: CreateOrderInput = {
      customerName: resolvedCustomerName,
      paymentMethod: isPlatformOrder ? "platform" : paymentMethod,
      amountPaid: effectivePaid,
      notes: composeOrderNotes(),
      channel: isPlatformOrder ? channel : "direct",
      externalRef: isPlatformOrder ? externalRef.trim() : "",
      items: cartEntries.map((entry) => ({
        menuId: entry.menu.id,
        quantity: entry.quantity,
        variantName: entry.variant?.name,
        notes: formatItemNoteText(itemNotes[entry.key]) || undefined,
      })),
    };

    async function saveLocallyOffline() {
      const queued = await enqueueOfflineOrder(orderPayload, user.storeId);
      const remaining = await listOfflineOrders(user.storeId);
      setPendingOfflineCount(remaining.length);

      const localOrder: Order = {
        id: -Date.now(),
        orderNumber: queued.tempOrderNumber,
        customerName: resolvedCustomerName || "Pelanggan Umum",
        cashierId: user.userId,
        cashierName: user.name,
        totalAmount,
        paymentMethod: orderPayload.paymentMethod,
        amountPaid: effectivePaid,
        changeAmount: Math.max(0, effectivePaid - totalAmount),
        status: "completed",
        notes: orderPayload.notes || "",
        channel: orderPayload.channel || "direct",
        channelName: activePlatform ? activePlatform.name : "Langsung",
        externalRef: orderPayload.externalRef || "",
        commissionPct: activePlatform?.commissionPct ?? 0,
        shiftId: activeShift ? activeShift.id : null,
        cancelReason: null,
        cancelledByName: null,
        cancelledAt: null,
        createdAt: queued.createdAt,
        items: cartEntries.map((entry, idx) => {
          const unitPrice = getMenuChannelPrice(
            entry.menu,
            channel,
            activeMarkupPct,
            entry.variant?.price
          );
          return {
            id: -(idx + 1),
            orderId: -Date.now(),
            menuId: entry.menu.id,
            menuName: entry.variant
              ? `${entry.menu.name} (${entry.variant.name})`
              : entry.menu.name,
            category: entry.menu.category,
            price: unitPrice,
            quantity: entry.quantity,
            subtotal: unitPrice * entry.quantity,
            notes: formatItemNoteText(itemNotes[entry.key]) || undefined,
          };
        }),
      };

      resetDraftState();
      setReceiptOrder(localOrder);
      setReceiptIsNew(true);
      showToast(
        "success",
        `Offline: ${queued.tempOrderNumber} disimpan di perangkat (otomatis sync saat online)`
      );
    }

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setIsOnline(false);
        await saveLocallyOffline();
        return;
      }

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal menyimpan pesanan");
        await refreshData();
        return;
      }

      resetDraftState();
      setReceiptOrder(data.order);
      setReceiptIsNew(true);
      await refreshData();
    } catch {
      setIsOnline(false);
      await saveLocallyOffline();
    } finally {
      setSubmitting(false);
    }
  }

  const stockMenus = useMemo(
    () => menus.filter((m) => m.trackStock),
    [menus]
  );

  const completedTodayCount = useMemo(
    () => orders.filter((o) => o.status === "completed").length,
    [orders]
  );

  const completedTodayRevenue = useMemo(
    () =>
      orders
        .filter((o) => o.status === "completed")
        .reduce((sum, o) => sum + o.totalAmount, 0),
    [orders]
  );

  const historyTotalPages = Math.max(
    1,
    Math.ceil(orders.length / historyPageSize)
  );
  const safeHistoryPage = Math.min(historyPage, historyTotalPages);

  const paginatedHistoryOrders = useMemo(() => {
    const start = (safeHistoryPage - 1) * historyPageSize;
    return orders.slice(start, start + historyPageSize);
  }, [orders, safeHistoryPage, historyPageSize]);

  const historyStartIdx =
    orders.length === 0 ? 0 : (safeHistoryPage - 1) * historyPageSize + 1;
  const historyEndIdx = Math.min(
    safeHistoryPage * historyPageSize,
    orders.length
  );

  const staleShift =
    shiftEnabled && activeShift ? isShiftStale(activeShift) : false;

  if (shiftEnabled && !activeShift && !closedShiftReport) {
    return (
      <>
        <DemoBanner storeId={user.storeId} />
        <OpenShiftModal
          user={user}
          storeName={settings.storeName}
          suggestedOpeningCash={lastClosedShift?.retainedCash ?? null}
          onOpened={(shift) => {
            setActiveShift(shift);
            showToast(
              "success",
              `Shift #${shift.shiftNumber} dibuka dengan modal ${formatRupiah(
                shift.openingCash
              )}`
            );
          }}
          onLogout={handleLogout}
          onError={(msg) => showToast("error", msg)}
        />
        {toast && (
          <div
            role="alert"
            className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl bg-red-700 text-white px-4 py-3 text-sm font-semibold shadow-lg"
          >
            {toast.message}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      className={`w-full max-w-full overflow-x-clip flex flex-col bg-[#F8FAFC] text-slate-900 ${
        activeTab === "order"
          ? "min-h-screen lg:h-screen lg:overflow-hidden"
          : "min-h-screen"
      }`}
    >
      {/* Top Navbar */}
      <DemoBanner storeId={user.storeId} />
      {!isOnline && (
        <div
          role="status"
          className="w-full bg-amber-50 border-b border-amber-200 text-amber-950 px-4 sm:px-6 py-2"
        >
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                <strong>Mode Offline:</strong> Tidak ada koneksi internet. Pesanan tetap bisa dicatat &amp; cetak struk, lalu otomatis terkirim saat internet kembali.
              </span>
            </span>
            {pendingOfflineCount > 0 && (
              <span className="font-mono font-bold text-amber-900">
                {pendingOfflineCount} menunggu sync
              </span>
            )}
          </div>
        </div>
      )}
      {staleShift && activeShift && (
        <div
          role="alert"
          className="w-full bg-red-50 border-b border-red-200 text-red-900 px-4 sm:px-6 py-2"
        >
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              <strong>Shift lama belum ditutup:</strong> Shift #{activeShift.shiftNumber}{" "}
              oleh <strong>{activeShift.cashierName}</strong> (dibuka{" "}
              {formatDateTimeWIB(activeShift.openedAt)} WIB). Tutup shift lama
              sebelum memulai shift baru.
            </span>
            <button
              type="button"
              onClick={async () => {
                await refreshData();
                setForceCloseMode(
                  user.role === "admin" || user.role === "superadmin"
                );
                setShowCloseShiftModal(true);
              }}
              className="px-3 py-1 rounded-md bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer"
            >
              {user.role === "admin" || user.role === "superadmin"
                ? "Tutup paksa"
                : "Tutup kasir"}
            </button>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-30 shrink-0 bg-white border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              logoUrl={settings.storeLogo}
              storeName={settings.storeName}
              size="sm"
            />
            <div className="min-w-0">
              <h1 className="font-bold text-slate-900 text-base leading-tight truncate">
                {settings.storeName}
              </h1>
              <p className="text-xs text-slate-600 truncate">
                Kasir: <span className="font-semibold text-slate-800">{user.name}</span>
              </p>
            </div>
          </div>

          {/* Center Mode Switch (Desktop): Walk-in | Ojol | Riwayat */}
          <nav
            aria-label="Navigasi Kasir"
            className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200"
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab("order");
                setChannel("direct");
                setExternalRef("");
              }}
              aria-current={
                activeTab === "order" && !isPlatformOrder ? "page" : undefined
              }
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === "order" && !isPlatformOrder
                  ? "bg-blue-700 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>{platforms.length > 0 ? "Walk-in" : "Kasir"}</span>
            </button>
            {platforms.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("order");
                  if (channel === "direct") {
                    setChannel(platforms[0].slug);
                  }
                }}
                aria-current={
                  activeTab === "order" && isPlatformOrder ? "page" : undefined
                }
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                  activeTab === "order" && isPlatformOrder
                    ? "bg-amber-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Bike className="w-4 h-4" aria-hidden="true" />
                <span>Ojol</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveTab("history");
                refreshData();
              }}
              aria-current={activeTab === "history" ? "page" : undefined}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === "history"
                  ? "bg-white text-blue-700 border border-slate-200"
                  : "text-slate-600 hover:text-slate-900 border border-transparent"
              }`}
            >
              <History className="w-4 h-4" aria-hidden="true" />
              <span>Riwayat</span>
            </button>
            {shiftEnabled && activeShift && (
              <>
                <span
                  aria-hidden="true"
                  className="h-5 w-px bg-slate-300 mx-1"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await refreshData();
                    setShowCashModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-white hover:text-slate-900 transition cursor-pointer whitespace-nowrap"
                >
                  <Wallet className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <span>Kas keluar</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await refreshData();
                    setForceCloseMode(false);
                    setShowCloseShiftModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold text-red-700 hover:bg-red-50 transition cursor-pointer whitespace-nowrap"
                >
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Tutup kasir</span>
                </button>
              </>
            )}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Online / Offline & Sync Status Indicator */}
            {!isOnline ? (
              <span
                title="Tidak ada koneksi internet — pesanan disimpan di perangkat"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold px-2.5 py-1 whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Offline</span>
                {pendingOfflineCount > 0 && (
                  <span className="font-mono tabular-nums">
                    ({pendingOfflineCount})
                  </span>
                )}
              </span>
            ) : pendingOfflineCount > 0 ? (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => syncOfflineOrders(false)}
                title="Klik untuk menyinkronkan pesanan offline ke server"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-blue-100 hover:bg-blue-200 border border-blue-300 text-blue-900 text-xs font-bold px-2.5 py-1 transition cursor-pointer whitespace-nowrap"
              >
                <CloudUpload
                  className={`w-3.5 h-3.5 shrink-0 ${
                    syncingOffline ? "animate-pulse" : ""
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {syncingOffline
                    ? "Sync..."
                    : `Sync (${pendingOfflineCount})`}
                </span>
              </button>
            ) : (
              <span
                title="Terhubung ke server"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold px-2.5 py-1 whitespace-nowrap"
              >
                <Wifi className="w-3.5 h-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                <span className="hidden sm:inline">Online</span>
              </span>
            )}

            <button
              type="button"
              onClick={refreshData}
              disabled={refreshing}
              aria-label="Segarkan stok dan riwayat"
              title="Segarkan stok & riwayat"
              className="w-10 h-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center transition cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>

            {(user.role === "admin" || user.role === "superadmin") && (
              <Link
                href="/admin"
                className="min-h-[40px] flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold px-3.5 py-2 transition whitespace-nowrap"
              >
                <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari akun"
              className="min-h-[40px] flex items-center gap-1.5 rounded-lg border border-slate-200 hover:bg-red-50 hover:border-red-200 hover:text-red-800 text-slate-700 text-xs sm:text-sm font-semibold px-3 py-2 transition cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>

        {/* Mobile Tab Bar */}
        <div className="md:hidden border-t border-slate-200 px-4 py-2 flex gap-2 bg-white">
          <button
            type="button"
            onClick={() => {
              setActiveTab("order");
              setChannel("direct");
              setExternalRef("");
            }}
            className={`flex-1 min-h-[40px] flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === "order" && !isPlatformOrder
                ? "bg-blue-700 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{platforms.length > 0 ? "Walk-in" : "Kasir"}</span>
          </button>
          {platforms.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveTab("order");
                if (channel === "direct") {
                  setChannel(platforms[0].slug);
                }
              }}
              className={`flex-1 min-h-[40px] flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeTab === "order" && isPlatformOrder
                  ? "bg-amber-600 text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              <Bike className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ojol</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab("history");
              refreshData();
            }}
            className={`flex-1 min-h-[40px] flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === "history"
                ? "bg-blue-700 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Riwayat</span>
          </button>
        </div>
        {shiftEnabled && activeShift && (
          <div className="md:hidden border-t border-slate-100 px-4 py-1.5 flex items-center justify-between gap-2 bg-slate-50 text-xs">
            <span className="text-slate-600 truncate">
              Shift #{activeShift.shiftNumber} · sejak {formatTimeWIB(activeShift.openedAt)}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await refreshData();
                  setShowCashModal(true);
                }}
                className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-800 font-semibold cursor-pointer"
              >
                Kas keluar
              </button>
              <button
                type="button"
                onClick={async () => {
                  await refreshData();
                  setForceCloseMode(false);
                  setShowCloseShiftModal(true);
                }}
                className="px-2.5 py-1 rounded-md border border-red-200 bg-red-50 text-red-700 font-semibold cursor-pointer"
              >
                Tutup kasir
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Accessible Toast Notification */}
      {toast && (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          aria-live={toast.type === "error" ? "assertive" : "polite"}
          className="fixed bottom-20 lg:bottom-5 right-4 sm:right-5 z-50 max-w-sm"
        >
          <div
            className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-semibold shadow-lg ${
              toast.type === "error"
                ? "bg-red-700 text-white"
                : "bg-slate-900 text-white"
            }`}
          >
            {toast.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2
                className="w-4 h-4 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
              {toast.message}
            </span>
            {toast.undoSnapshot && (
              <button
                type="button"
                onClick={() => restoreSnapshot(toast.undoSnapshot!)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Batalkan</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Tutup notifikasi"
              className="p-1 rounded-md text-slate-200 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Surface */}
      {activeTab === "order" ? (
        <main className="flex-1 lg:min-h-0 max-w-[1600px] w-full mx-auto flex flex-col lg:flex-row lg:overflow-hidden">
          {/* LEFT: Menu Catalog Workspace */}
          <section className="flex-1 lg:min-h-0 lg:overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4">
            {/* Category Filter + Quick Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div
                className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5"
                role="tablist"
                aria-label="Kategori Menu"
              >
                {categories.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    role="tab"
                    aria-selected={selectedCategory === cat.key}
                    onClick={() => setSelectedCategory(cat.key)}
                    className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                      selectedCategory === cat.key
                        ? "bg-blue-700 text-white"
                        : "bg-white text-slate-700 border border-slate-200 hover:border-slate-400 hover:text-slate-900"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-56 shrink-0">
                <Search
                  className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  maxLength={100}
                  aria-label="Cari menu"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari menu... (/)"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white pl-9 pr-8 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-700 transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Ojol Markup Banner above Menu Grid */}
            {isPlatformOrder && activePlatform && activeMarkupPct > 0 && (
              <div className="rounded-xl bg-orange-50 border border-orange-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-orange-950">
                <div className="flex items-center gap-2">
                  <Bike
                    className="w-4 h-4 text-orange-600 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    <strong>Harga Mode {activePlatform.name}:</strong> otomatis
                    memakai markup{" "}
                    <strong className="font-mono">+{activeMarkupPct}%</strong>{" "}
                    (dibulatkan ke Rp 500).
                  </span>
                </div>
                <span className="font-mono text-[11px] font-semibold text-orange-800">
                  Komisi {activePlatform.commissionPct}%
                </span>
              </div>
            )}

            {/* Menu Pad Grid */}
            {filteredMenus.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 py-14 px-4 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Menu tidak ditemukan
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Coba pilih kategori &ldquo;Semua&rdquo; atau hapus kata kunci pencarian.
                </p>
                {(searchQuery || selectedCategory !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedCategory("all");
                    }}
                    className="mt-3 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    Tampilkan Semua Menu
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filteredMenus.map((menu) => {
                  const qtyInCart = menuQtyInCart.get(menu.id) ?? 0;
                  const eff = getEffectiveStock(menu);
                  const remaining = eff.tracked
                    ? Math.max(0, eff.stock - qtyInCart)
                    : null;
                  const outOfStock = eff.tracked && eff.stock <= 0;
                  const lowStock =
                    remaining !== null && remaining > 0 && remaining <= 5;
                  const atMaxStock = eff.tracked && qtyInCart >= eff.stock;
                  const tag = getMenuTag(menu, categoryMap);
                  const hasPhoto = Boolean(menu.imageUrl);
                  const bundleSummary = formatBundleSummary(menu);
                  const variants = menu.variants ?? [];
                  const hasVariants = variants.length > 0;
                  const displayPrice = getMenuChannelPrice(
                    menu,
                    channel,
                    activeMarkupPct,
                    hasVariants
                      ? Math.min(...variants.map((v) => v.price))
                      : undefined
                  );

                  return (
                    <button
                      key={menu.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => handleMenuCardClick(menu)}
                      className={`group relative overflow-hidden text-left rounded-xl p-4 border transition flex flex-col justify-between min-h-[148px] lg:min-h-[176px] ${
                        outOfStock
                          ? hasPhoto
                            ? "bg-slate-900 border-dashed border-slate-400 text-white cursor-not-allowed"
                            : "bg-slate-100 border-dashed border-slate-300 text-slate-600 cursor-not-allowed"
                          : qtyInCart > 0
                          ? hasPhoto
                            ? "bg-slate-900 border-2 border-blue-600 ring-2 ring-blue-500/30 cursor-pointer active:scale-[0.985]"
                            : "bg-blue-50/60 border-2 border-blue-700 cursor-pointer active:scale-[0.985]"
                          : hasPhoto
                          ? "bg-slate-900 border-slate-300 hover:border-blue-600 cursor-pointer active:scale-[0.985]"
                          : "bg-white border-slate-200 hover:border-blue-700 cursor-pointer active:scale-[0.985]"
                      }`}
                    >
                      {hasPhoto && (
                        <>
                          <img
                            src={menu.imageUrl}
                            alt=""
                            aria-hidden="true"
                            className={`absolute inset-0 w-full h-full object-cover transition-transform duration-300 ${
                              outOfStock
                                ? "grayscale opacity-55"
                                : "group-hover:scale-105"
                            }`}
                          />
                          <div
                            aria-hidden="true"
                            className={`absolute inset-0 ${
                              outOfStock
                                ? "bg-slate-950/70"
                                : qtyInCart > 0
                                ? "bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-blue-950/45"
                                : "bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/35"
                            }`}
                          />
                        </>
                      )}

                      <div className="relative z-10">
                        {/* Top Tag + In-Bounds Quantity Pill */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold tracking-wide whitespace-nowrap ${
                              hasPhoto ? `${tag.className} shadow-sm` : tag.className
                            }`}
                          >
                            {tag.label}
                          </span>

                          {qtyInCart > 0 ? (
                            <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-2 rounded-md bg-blue-700 text-white text-xs font-bold font-mono tabular-nums shadow-sm">
                              {qtyInCart}×
                            </span>
                          ) : outOfStock ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-100 text-red-800 text-[11px] font-bold whitespace-nowrap shadow-sm">
                              HABIS
                            </span>
                          ) : null}
                        </div>

                        <h2
                          className={`font-bold text-sm sm:text-base leading-snug ${
                            hasPhoto
                              ? "text-white drop-shadow-sm"
                              : "text-slate-900"
                          }`}
                        >
                          {menu.name}
                        </h2>

                        {hasVariants && (
                          <p
                            className={`text-[11px] font-semibold mt-1 truncate ${
                              hasPhoto ? "text-violet-200" : "text-violet-700"
                            }`}
                          >
                            {variants.length} varian · {variants.map((v) => v.name).join(" / ")}
                          </p>
                        )}

                        {bundleSummary && (
                          <p
                            title={bundleSummary}
                            className={`text-[11px] leading-snug mt-1 line-clamp-2 ${
                              hasPhoto ? "text-slate-200/90" : "text-slate-500"
                            }`}
                          >
                            {bundleSummary}
                          </p>
                        )}

                        {menu.trackStock && !outOfStock && remaining !== null && (
                          <p
                            className={`text-xs font-semibold mt-1 tabular-nums ${
                              hasPhoto
                                ? remaining === 0
                                  ? "text-red-300"
                                  : lowStock
                                  ? "text-amber-300"
                                  : "text-emerald-300"
                                : remaining === 0
                                ? "text-red-700"
                                : lowStock
                                ? "text-amber-800"
                                : "text-emerald-800"
                            }`}
                          >
                            {remaining === 0
                              ? "Maksimal di keranjang"
                              : lowStock
                              ? `Menipis · sisa ${remaining} porsi`
                              : `Sisa ${remaining} porsi`}
                          </p>
                        )}
                      </div>

                      <div
                        className={`relative z-10 mt-3 pt-2.5 border-t flex items-center justify-between gap-2 ${
                          hasPhoto ? "border-white/20" : "border-slate-200/80"
                        }`}
                      >
                        <span
                          className={`font-mono font-bold text-sm sm:text-base tabular-nums ${
                            hasPhoto
                              ? "text-white drop-shadow-sm"
                              : "text-slate-900"
                          }`}
                        >
                          {hasVariants && (
                            <span className="text-[11px] font-sans font-normal opacity-80 mr-1">
                              Mulai
                            </span>
                          )}
                          {formatRupiah(displayPrice)}
                        </span>
                        {!outOfStock && (
                          <span
                            aria-hidden="true"
                            className={`w-8 h-8 rounded-lg flex items-center justify-center transition shrink-0 ${
                              atMaxStock
                                ? "bg-slate-200 text-slate-500"
                                : qtyInCart > 0
                                ? "bg-blue-700 text-white shadow-sm"
                                : hasPhoto
                                ? "bg-white/90 text-slate-900 group-hover:bg-blue-700 group-hover:text-white shadow-sm"
                                : "bg-slate-100 text-slate-800 group-hover:bg-blue-700 group-hover:text-white"
                            }`}
                          >
                            <Plus className="w-4 h-4" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* RIGHT: Full-Height Pinned Cart & Checkout Dock */}
          <aside
            id="cart-panel"
            ref={cartPanelRef}
            className="w-full lg:w-[420px] xl:w-[440px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col lg:h-full"
          >
            {/* Cart Header */}
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-900 text-base">
                  {isPlatformOrder ? "Order Ojol" : "Pesanan Aktif"}
                </h2>
                {totalItems > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-xs font-bold font-mono tabular-nums">
                    {totalItems} item
                  </span>
                )}
              </div>
              {cartEntries.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearCartWithUndo}
                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold text-red-700 hover:bg-red-50 transition cursor-pointer"
                >
                  Kosongkan
                </button>
              )}
            </div>

            {/* Order Mode Controls (Walk-in vs Ojol) + Customer/Ref + Global Note */}
            <div className="px-5 py-3.5 border-b border-slate-200 bg-white space-y-3 shrink-0">
              {isPlatformOrder && activePlatform ? (
                <>
                  {/* Ojol Platform Pills */}
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Pilih platform ojol"
                  >
                    {platforms.map((p) => (
                      <button
                        key={p.slug}
                        type="button"
                        aria-pressed={channel === p.slug}
                        onClick={() => setChannel(p.slug)}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${
                          channel === p.slug
                            ? "bg-amber-600 border-amber-600 text-white shadow-xs"
                            : "bg-white border-slate-300 text-slate-700 hover:border-slate-500"
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>

                  {/* Kode Order Ojol (Wajib, Coral Border) + Optional Customer/Driver */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="pos-external-ref"
                        className="block text-[11px] font-bold text-[#D85A30] mb-1"
                      >
                        Kode order ojol (wajib)
                      </label>
                      <input
                        id="pos-external-ref"
                        type="text"
                        required
                        maxLength={30}
                        value={externalRef}
                        onChange={(e) => setExternalRef(e.target.value)}
                        placeholder="Misal GF-84721"
                        className="w-full min-h-[40px] rounded-xl border-2 border-[#E86F51] bg-white px-3 py-2 text-sm font-mono font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-[#D85A30] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="pos-ojol-customer"
                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                      >
                        Pelanggan / Driver
                      </label>
                      <input
                        id="pos-ojol-customer"
                        type="text"
                        maxLength={50}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Opsional"
                        className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#D85A30]"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Walk-in Dining Mode Toggle */}
                  <div
                    className="grid grid-cols-2 gap-2"
                    role="group"
                    aria-label="Jenis pesanan"
                  >
                    <button
                      type="button"
                      aria-pressed={diningMode === "dine_in"}
                      onClick={() => setDiningMode("dine_in")}
                      className={`min-h-[40px] py-2 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                        diningMode === "dine_in"
                          ? "bg-slate-900 text-white"
                          : "bg-white border border-slate-300 text-slate-700 hover:border-slate-500"
                      }`}
                    >
                      Makan Sini
                    </button>
                    <button
                      type="button"
                      aria-pressed={diningMode === "takeaway"}
                      onClick={() => setDiningMode("takeaway")}
                      className={`min-h-[40px] py-2 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                        diningMode === "takeaway"
                          ? "bg-slate-900 text-white"
                          : "bg-white border border-slate-300 text-slate-700 hover:border-slate-500"
                      }`}
                    >
                      Bungkus
                    </button>
                  </div>

                  {/* Meja + Nama Pelanggan */}
                  <div className="flex gap-2">
                    {diningMode === "dine_in" && (
                      <div className="w-24 shrink-0">
                        <label
                          htmlFor="pos-table-number"
                          className="block text-[11px] font-semibold text-slate-600 mb-1"
                        >
                          Meja
                        </label>
                        <input
                          id="pos-table-number"
                          type="text"
                          inputMode="numeric"
                          maxLength={3}
                          value={tableNumber}
                          onChange={(e) => {
                            const digits = e.target.value
                              .replace(/[^0-9]/g, "")
                              .slice(0, 3);
                            const normalized = digits.replace(/^0+/, "");
                            setTableNumber(normalized);
                          }}
                          placeholder="12"
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-blue-700"
                        />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="pos-customer-name"
                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                      >
                        Nama pelanggan
                      </label>
                      <input
                        id="pos-customer-name"
                        type="text"
                        maxLength={50}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Opsional (misal Pak Budi)"
                        className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Dashed Global Order Note Button / Input */}
              {showExtraFields || notes.trim() ? (
                <div className="relative">
                  <label htmlFor="pos-order-notes" className="sr-only">
                    Catatan untuk seluruh order
                  </label>
                  <input
                    id="pos-order-notes"
                    type="text"
                    maxLength={100}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Catatan untuk seluruh order..."
                    className="w-full min-h-[40px] rounded-xl border border-blue-300 bg-blue-50/40 pl-3 pr-9 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setNotes("");
                      setShowExtraFields(false);
                    }}
                    aria-label="Hapus catatan order"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowExtraFields(true)}
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 hover:border-blue-600 hover:bg-blue-50/40 text-left text-xs font-semibold text-blue-700 transition cursor-pointer"
                >
                  + Catatan untuk seluruh order
                </button>
              )}
            </div>

            {/* Scrollable Line Items — Spacious, Category-Labeled, Per-Item Notes */}
            <div className="flex-1 lg:min-h-0 lg:overflow-y-auto px-5 py-2 divide-y divide-slate-200">
              {cartEntries.length === 0 ? (
                <div className="py-12 text-center">
                  <ShoppingBag
                    className="w-8 h-8 mx-auto mb-2 text-slate-400"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold text-slate-700">
                    Belum ada menu dipilih
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Ketuk menu di kiri untuk mulai mencatat pesanan.
                  </p>
                </div>
              ) : (
                cartEntries.map((entry) => {
                  const { key: entryKey, menu, variant, quantity } = entry;
                  const displayName = variant
                    ? `${menu.name} (${variant.name})`
                    : menu.name;
                  const unitPrice = getMenuChannelPrice(
                    menu,
                    channel,
                    activeMarkupPct,
                    variant?.price
                  );
                  const noteEntry = itemNotes[entryKey];
                  const activeChips = noteEntry?.chips ?? [];
                  const activeCustom = noteEntry?.custom?.trim() ?? "";
                  const catLabel = (
                    categoryMap[menu.category] ||
                    CATEGORY_LABELS[menu.category] ||
                    menu.category
                  ).toUpperCase();
                  const bundleSummary = formatBundleSummary(menu);

                  return (
                    <div key={entryKey} className="py-3.5 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {catLabel}
                      </div>
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-sm text-slate-900 leading-snug">
                            {menu.name}
                            {variant && (
                              <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 text-[11px] font-bold align-middle">
                                {variant.name}
                              </span>
                            )}
                          </div>
                          {bundleSummary && (
                            <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
                              {bundleSummary}
                            </div>
                          )}
                          <div className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                            {formatRupiah(unitPrice)}
                            {quantity > 1 && (
                              <span className="text-slate-900 font-semibold">
                                {" "}
                                × {quantity} = {formatRupiah(unitPrice * quantity)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Compact 3-Part Qty Control (Trash when qty=1, Minus when qty>1) */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateCartQty(entry, -1)}
                            className={`w-9 h-9 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                              quantity === 1
                                ? "border-slate-300 bg-white text-red-600 hover:bg-red-50 hover:border-red-300"
                                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                            }`}
                            aria-label={
                              quantity === 1
                                ? `Hapus ${displayName} dari keranjang`
                                : `Kurangi ${displayName}`
                            }
                          >
                            {quantity === 1 ? (
                              <Trash2 className="w-4 h-4" />
                            ) : (
                              <Minus className="w-4 h-4" />
                            )}
                          </button>
                          <span className="w-6 text-center text-sm font-bold font-mono tabular-nums text-slate-900">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(entry, 1)}
                            className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-700 flex items-center justify-center text-blue-700 transition cursor-pointer"
                            aria-label={`Tambah ${displayName}`}
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Per-Item Note Chips + "+ Catatan" Button */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeChips.map((chip) => (
                          <span
                            key={chip}
                            className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold"
                          >
                            <span>{chip}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setItemNotes((prev) => {
                                  const cur = prev[entryKey] ?? {
                                    chips: [],
                                    custom: "",
                                  };
                                  return {
                                    ...prev,
                                    [entryKey]: {
                                      ...cur,
                                      chips: cur.chips.filter((c) => c !== chip),
                                    },
                                  };
                                })
                              }
                              aria-label={`Hapus catatan ${chip} dari ${displayName}`}
                              className="p-0.5 rounded-full hover:bg-blue-200/70 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                        {activeCustom && (
                          <span className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold">
                            <span className="max-w-[180px] truncate">
                              {activeCustom}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setItemNotes((prev) => {
                                  const cur = prev[entryKey] ?? {
                                    chips: [],
                                    custom: "",
                                  };
                                  return {
                                    ...prev,
                                    [entryKey]: { ...cur, custom: "" },
                                  };
                                })
                              }
                              aria-label={`Hapus catatan tambahan dari ${displayName}`}
                              className="p-0.5 rounded-full hover:bg-blue-200/70 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setNoteModalTarget({ key: entryKey, label: displayName })
                          }
                          className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-dashed border-slate-300 hover:border-blue-600 hover:bg-blue-50/40 text-xs font-semibold text-blue-700 transition cursor-pointer"
                        >
                          + Catatan
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Clean Pinned Footer — Page 2 (Ojol) & Page 3 (Walk-in) */}
            <div className="px-5 py-4 border-t border-slate-200 bg-white space-y-3 shrink-0">
              {isPlatformOrder && activePlatform ? (
                (() => {
                  const commissionAmount = computeCommission(
                    totalAmount,
                    activePlatform.commissionPct
                  );
                  const netAmount = totalAmount - commissionAmount;
                  const canSubmitOjol =
                    !submitting &&
                    cartEntries.length > 0 &&
                    externalRef.trim().length > 0;

                  return (
                    <>
                      <div className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 font-medium">
                            Pembayaran
                          </span>
                          <span className="font-bold text-emerald-700">
                            Dibayar via {activePlatform.name}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 font-medium">
                            Total ({totalItems} item)
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatRupiah(totalAmount)}
                          </span>
                        </div>
                        {activePlatform.commissionPct > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">
                              Komisi ({activePlatform.commissionPct}%)
                            </span>
                            <span className="font-mono font-semibold text-red-700 tabular-nums">
                              −{formatRupiah(commissionAmount)}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-baseline justify-between gap-2 pt-2 border-t border-slate-200">
                        <span className="text-sm font-bold text-slate-900">
                          Pendapatan bersih
                        </span>
                        <span className="text-2xl font-extrabold font-mono tracking-tight tabular-nums text-emerald-800">
                          {formatRupiah(netAmount)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={!canSubmitOjol}
                        onClick={() => handleCheckout()}
                        className={`w-full min-h-[48px] py-3 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition ${
                          canSubmitOjol
                            ? "bg-[#D85A30] hover:bg-[#C04C25] active:bg-[#A6401E] text-white cursor-pointer"
                            : "bg-slate-200 text-slate-500 cursor-not-allowed"
                        }`}
                      >
                        <Printer className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {submitting
                            ? "Menyimpan..."
                            : cartEntries.length === 0
                            ? "Pilih Menu Dulu"
                            : !externalRef.trim()
                            ? "Isi Kode Order Ojol"
                            : "Simpan & cetak tiket"}
                        </span>
                      </button>
                    </>
                  );
                })()
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-600">
                      Total ({totalItems} item)
                    </span>
                    <span className="text-2xl font-extrabold font-mono tracking-tight tabular-nums text-slate-900">
                      {formatRupiah(totalAmount)}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={submitting || cartEntries.length === 0}
                    onClick={() => setShowPaymentModal(true)}
                    className={`w-full min-h-[48px] py-3 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition ${
                      !submitting && cartEntries.length > 0
                        ? "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white cursor-pointer"
                        : "bg-slate-200 text-slate-500 cursor-not-allowed"
                    }`}
                  >
                    <span>
                      {cartEntries.length === 0 ? "Pilih Menu Dulu" : "Bayar"}
                    </span>
                  </button>
                </>
              )}
            </div>
          </aside>
        </main>
      ) : (
        /* TODAY HISTORY TAB */
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
          <div
            className={`grid grid-cols-1 gap-3 ${
              stockEnabled ? "sm:grid-cols-3" : "sm:grid-cols-2"
            }`}
          >
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-600">
                Pesanan Selesai Hari Ini
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
                {completedTodayCount} transaksi
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-semibold text-slate-600">
                Total Omzet Hari Ini
              </div>
              <div className="text-2xl font-bold font-mono text-blue-700 mt-1 tabular-nums">
                {formatRupiah(completedTodayRevenue)}
              </div>
            </div>
            {stockEnabled && (
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-xs font-semibold text-slate-600">
                  Sisa Stok Menu
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {stockMenus.map((m) => (
                    <span
                      key={m.id}
                      className={`text-xs font-bold font-mono px-2.5 py-1 rounded-md border tabular-nums ${
                        m.stock === 0
                          ? "bg-red-50 text-red-800 border-red-200"
                          : m.stock <= 5
                          ? "bg-amber-50 text-amber-900 border-amber-300"
                          : "bg-slate-100 text-slate-800 border-slate-200"
                      }`}
                    >
                      {m.name}: {m.stock} porsi
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-900 text-base">
                  Riwayat Transaksi Hari Ini{" "}
                  <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                    ({orders.length})
                  </span>
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Pembatalan pesanan dilakukan oleh Admin di menu Pesanan agar stok tercatat rapi.
                </p>
              </div>
              {orders.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <label htmlFor="pos-history-page-size" className="font-semibold">
                    Tampilkan:
                  </label>
                  <select
                    id="pos-history-page-size"
                    value={historyPageSize}
                    onChange={(e) => {
                      setHistoryPageSize(Number(e.target.value));
                      setHistoryPage(1);
                    }}
                    className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900"
                  >
                    {HISTORY_PAGE_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size} / halaman
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {orders.length === 0 ? (
              <div className="py-14 px-4 text-center">
                <History
                  className="w-8 h-8 mx-auto mb-2 text-slate-400"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-slate-700">
                  Belum ada transaksi hari ini
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("order")}
                  className="mt-3 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Buat Pesanan Pertama
                </button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-200">
                  {paginatedHistoryOrders.map((order) => (
                  <div
                    key={order.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 transition"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-900">
                          {order.orderNumber}
                        </span>
                        <span className="text-xs font-mono text-slate-600">
                          {formatTimeWIB(order.createdAt)} WIB
                        </span>
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded-md whitespace-nowrap ${
                            order.status === "completed"
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {order.status === "completed"
                            ? "Selesai"
                            : "Dibatalkan"}
                        </span>
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded-md whitespace-nowrap ${
                            order.paymentMethod === "platform"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {paymentLabel(order)}
                        </span>
                      </div>

                      <div className="text-sm font-semibold text-slate-900">
                        {order.customerName}
                      </div>

                      <div className="text-xs text-slate-600">
                        {order.items
                          .map((i) =>
                            i.notes
                              ? `${i.quantity}× ${i.menuName} (${i.notes})`
                              : `${i.quantity}× ${i.menuName}`
                          )
                          .join(" • ")}
                      </div>

                      {order.notes && (
                        <div className="text-xs text-slate-600">
                          Catatan: {order.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="text-right">
                        <div
                          className={`font-mono font-bold text-base tabular-nums ${
                            order.status === "cancelled"
                              ? "line-through text-slate-500"
                              : "text-slate-900"
                          }`}
                        >
                          {formatRupiah(order.totalAmount)}
                        </div>
                        <div className="text-xs text-slate-600">
                          Kasir: {order.cashierName}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setReceiptOrder(order);
                          setReceiptIsNew(false);
                        }}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:border-blue-700 hover:text-blue-700 text-slate-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="w-4 h-4" aria-hidden="true" />
                        <span>Struk</span>
                      </button>
                    </div>
                  </div>
                ))}
                </div>

                {/* Pagination Footer */}
                <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    Menampilkan <strong>{historyStartIdx}</strong>–
                    <strong>{historyEndIdx}</strong> dari{" "}
                    <strong>{orders.length}</strong> transaksi
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <button
                      type="button"
                      disabled={safeHistoryPage <= 1}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                      className={`min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold transition whitespace-nowrap ${
                        safeHistoryPage <= 1
                          ? "bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed"
                          : "bg-white border-slate-300 text-slate-800 hover:bg-slate-100 cursor-pointer"
                      }`}
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      <span>Sebelumnya</span>
                    </button>

                    <span className="text-xs font-semibold font-mono text-slate-700 px-2 tabular-nums whitespace-nowrap">
                      Hal {safeHistoryPage} / {historyTotalPages}
                    </span>

                    <button
                      type="button"
                      disabled={safeHistoryPage >= historyTotalPages}
                      onClick={() =>
                        setHistoryPage((p) =>
                          Math.min(historyTotalPages, p + 1)
                        )
                      }
                      className={`min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold transition whitespace-nowrap ${
                        safeHistoryPage >= historyTotalPages
                          ? "bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed"
                          : "bg-white border-slate-300 text-slate-800 hover:bg-slate-100 cursor-pointer"
                      }`}
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </main>
      )}

      {/* Smart Mobile Sticky Bar — hides automatically when #cart-panel is in viewport */}
      {activeTab === "order" && totalItems > 0 && !cartVisible && (
        <div className="lg:hidden sticky bottom-0 z-20 bg-white border-t border-slate-300 px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-600">
              {totalItems} item dipilih
            </div>
            <div className="font-mono font-extrabold text-lg text-slate-900 tabular-nums">
              {formatRupiah(totalAmount)}
            </div>
          </div>
          <a
            href="#cart-panel"
            className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold whitespace-nowrap"
          >
            Lanjut Bayar
          </a>
        </div>
      )}

      {/* Variant Picker Modal (1-tap add to cart) */}
      {variantPickerMenu && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setVariantPickerMenu(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Pilih varian ${variantPickerMenu.name}`}
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-violet-700">
                  Pilih Varian
                </p>
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {variantPickerMenu.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setVariantPickerMenu(null)}
                aria-label="Tutup pilihan varian"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-[65vh] overflow-y-auto">
              {(variantPickerMenu.variants ?? []).map((v) => {
                const vPrice = getMenuChannelPrice(
                  variantPickerMenu,
                  channel,
                  activeMarkupPct,
                  v.price
                );
                const vQty =
                  cart[makeCartKey(variantPickerMenu.id, v.name)] ?? 0;
                return (
                  <button
                    key={v.name}
                    type="button"
                    onClick={() => {
                      addToCart(variantPickerMenu, v);
                      setVariantPickerMenu(null);
                    }}
                    className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition cursor-pointer active:scale-[0.99] ${
                      vQty > 0
                        ? "border-blue-600 bg-blue-50/70 hover:bg-blue-50"
                        : "border-slate-200 bg-white hover:border-blue-600 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-bold text-sm text-slate-900 truncate">
                        {v.name}
                      </span>
                      {vQty > 0 && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-700 text-white text-[11px] font-mono font-bold tabular-nums">
                          {vQty}×
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-sm text-slate-900 tabular-nums shrink-0">
                      {formatRupiah(vPrice)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Per-Item Note Modal */}
      <ItemNoteModal
        open={noteModalTarget !== null}
        menuName={noteModalTarget?.label ?? ""}
        initialChips={
          noteModalTarget ? itemNotes[noteModalTarget.key]?.chips ?? [] : []
        }
        initialCustomNote={
          noteModalTarget ? itemNotes[noteModalTarget.key]?.custom ?? "" : ""
        }
        quickNotes={quickNotes}
        savingQuickNotes={savingQuickNotes}
        onPersistQuickNotes={persistQuickNotes}
        onResetQuickNotes={() => persistQuickNotes(DEFAULT_QUICK_NOTE_CHIPS)}
        onClose={() => setNoteModalTarget(null)}
        onSave={(chips, custom) => {
          if (!noteModalTarget) return;
          setItemNotes((prev) => ({
            ...prev,
            [noteModalTarget.key]: { chips, custom },
          }));
          setNoteModalTarget(null);
        }}
      />

      {/* Walk-in Payment Modal (Tunai / QRIS) */}
      <PaymentModal
        open={showPaymentModal}
        totalItems={totalItems}
        totalAmount={totalAmount}
        diningLabel={diningMode === "takeaway" ? "Bungkus" : "Makan Sini"}
        paymentMethod={paymentMethod}
        onChangePaymentMethod={(m) => setPaymentMethod(m)}
        cashInput={cashInput}
        onChangeCashInput={setCashInput}
        parsedCash={parsedCash}
        changeAmount={changeAmount}
        quickCashOptions={quickCashOptions}
        cartEntries={cartEntries.map(({ menu, variant, quantity }) => ({
          menu: variant ? { ...menu, name: `${menu.name} (${variant.name})` } : menu,
          quantity,
          unitPrice: getMenuChannelPrice(
            menu,
            channel,
            activeMarkupPct,
            variant?.price
          ),
        }))}
        qrisImage={settings.qrisImage ?? ""}
        submitting={submitting}
        onClose={() => setShowPaymentModal(false)}
        onConfirm={() => handleCheckout()}
      />

      {/* Shift Modals: Cash Movement, Close Shift, Shift Report */}
      {shiftEnabled && activeShift && (
        <>
          <CashMovementModal
            open={showCashModal}
            shift={activeShift}
            onClose={() => setShowCashModal(false)}
            onSaved={(updatedShift, message) => {
              setActiveShift(updatedShift);
              showToast("success", message);
            }}
            onError={(msg) => showToast("error", msg)}
          />
          <CloseShiftModal
            open={showCloseShiftModal}
            shift={activeShift}
            hasPendingCart={cartEntries.length > 0}
            blindMode={Boolean(settings.blindShiftClose) && !forceCloseMode}
            forceClose={forceCloseMode}
            onClose={() => setShowCloseShiftModal(false)}
            onClosed={(closedShift) => {
              setShowCloseShiftModal(false);
              setForceCloseMode(false);
              setLastClosedShift(closedShift);
              setActiveShift(null);
              setClosedShiftReport(closedShift);
            }}
            onError={(msg) => showToast("error", msg)}
          />
        </>
      )}

      <ShiftReportModal
        shift={closedShiftReport}
        settings={settings}
        onClose={() => setClosedShiftReport(null)}
      />

      {/* Receipt Modal */}
      <ReceiptModal
        order={receiptOrder}
        settings={settings}
        menus={menus}
        isNewOrder={receiptIsNew}
        onClose={() => setReceiptOrder(null)}
      />
    </div>
  );
}
