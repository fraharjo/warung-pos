"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Store as StoreIcon,
  Search,
  RefreshCw,
  LogOut,
  Power,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  X,
  LayoutDashboard,
  ShoppingCart,
  CalendarPlus,
  KeyRound,
  Trash2,
  Clock,
  Infinity as InfinityIcon,
  Phone,
  Save,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatDateShortID, formatDateTimeWIB, formatRupiah } from "@/lib/format";
import type { SessionUser, Store } from "@/lib/types";

interface SuperAdminClientProps {
  user: SessionUser;
  initialStores: Store[];
  initialSupportWa?: string;
}

const SUSPEND_PRESETS = [
  "Masa langganan habis",
  "Menunggu konfirmasi pembayaran",
  "Akun tidak aktif / spam",
] as const;

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function getRemainingDays(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

function isStoreExpired(store: Store): boolean {
  if (!store.expiresAt) return false;
  return new Date(store.expiresAt).getTime() < Date.now();
}

export function SuperAdminClient({
  user,
  initialStores,
  initialSupportWa = "",
}: SuperAdminClientProps) {
  const [stores, setStores] = useState<Store[]>(initialStores);
  const [supportWa, setSupportWa] = useState(initialSupportWa);
  const [savingWa, setSavingWa] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "trial" | "inactive"
  >("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Modals
  const [suspendTarget, setSuspendTarget] = useState<Store | null>(null);
  const [suspendReason, setSuspendReason] = useState("");

  const [subTarget, setSubTarget] = useState<Store | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Store | null>(null);

  const [resetOwnerTarget, setResetOwnerTarget] = useState<Store | null>(null);
  const [resetOwnerPassword, setResetOwnerPassword] = useState("");

  const [showOwnPwModal, setShowOwnPwModal] = useState(false);
  const [ownCurrentPw, setOwnCurrentPw] = useState("");
  const [ownNewPw, setOwnNewPw] = useState("");
  const [ownConfirmPw, setOwnConfirmPw] = useState("");
  const [savingOwnPw, setSavingOwnPw] = useState(false);
  const [ownPwError, setOwnPwError] = useState("");

  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  }

  async function refreshStores() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/superadmin/stores");
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal memuat daftar warung");
        return;
      }
      setStores(data.stores ?? []);
    } catch {
      showToast("error", "Koneksi gagal saat memuat daftar warung");
    } finally {
      setRefreshing(false);
    }
  }

  async function patchStore(
    store: Store,
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setBusyId(store.id);
    try {
      const res = await fetch(`/api/superadmin/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal memperbarui warung");
        return false;
      }
      setStores((prev) =>
        prev.map((s) =>
          s.id === store.id
            ? {
                ...s,
                isActive: data.store.isActive,
                plan: data.store.plan,
                expiresAt: data.store.expiresAt,
                suspendReason: data.store.suspendReason,
              }
            : s
        )
      );
      showToast("success", successMsg);
      return true;
    } catch {
      showToast("error", "Koneksi gagal saat memperbarui warung");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmSuspend(e: React.FormEvent) {
    e.preventDefault();
    if (!suspendTarget) return;
    const ok = await patchStore(
      suspendTarget,
      { isActive: false, suspendReason: suspendReason.trim() },
      `Warung "${suspendTarget.name}" dinonaktifkan.`
    );
    if (ok) {
      setSuspendTarget(null);
      setSuspendReason("");
    }
  }

  async function handleDeleteStore() {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const res = await fetch(`/api/superadmin/stores/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast("error", data.error || "Gagal menghapus warung");
        return;
      }
      setStores((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      showToast("success", `Warung "${deleteTarget.name}" dihapus permanen.`);
      setDeleteTarget(null);
    } catch {
      showToast("error", "Koneksi gagal saat menghapus warung");
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetOwnerPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetOwnerTarget) return;
    if (resetOwnerPassword.length < 4) {
      showToast("error", "Password baru minimal 4 karakter");
      return;
    }
    setBusyId(resetOwnerTarget.id);
    try {
      const res = await fetch(
        `/api/superadmin/stores/${resetOwnerTarget.id}/reset-owner-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: resetOwnerPassword }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal reset password pemilik");
        return;
      }
      showToast(
        "success",
        `Password pemilik @${data.owner.username} (${resetOwnerTarget.name}) berhasil direset.`
      );
      setResetOwnerTarget(null);
      setResetOwnerPassword("");
    } catch {
      showToast("error", "Koneksi gagal saat mereset password");
    } finally {
      setBusyId(null);
    }
  }

  async function handleChangeOwnPassword(e: React.FormEvent) {
    e.preventDefault();
    setOwnPwError("");
    if (!ownCurrentPw) {
      setOwnPwError("Password saat ini wajib diisi.");
      return;
    }
    if (ownNewPw.length < 4 || ownNewPw.length > 128) {
      setOwnPwError("Password baru harus 4–128 karakter.");
      return;
    }
    if (ownNewPw !== ownConfirmPw) {
      setOwnPwError("Konfirmasi password baru tidak cocok.");
      return;
    }
    setSavingOwnPw(true);
    try {
      const res = await fetch("/api/superadmin/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: ownCurrentPw,
          newPassword: ownNewPw,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOwnPwError(data.error || "Gagal mengganti password");
        return;
      }
      showToast("success", "Password Super Admin berhasil diperbarui.");
      setShowOwnPwModal(false);
      setOwnCurrentPw("");
      setOwnNewPw("");
      setOwnConfirmPw("");
    } catch {
      setOwnPwError("Koneksi gagal saat mengganti password.");
    } finally {
      setSavingOwnPw(false);
    }
  }

  async function handleSaveSupportWa(e: React.FormEvent) {
    e.preventDefault();
    setSavingWa(true);
    try {
      const res = await fetch("/api/superadmin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ supportWa: supportWa.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal menyimpan nomor WhatsApp CS");
        return;
      }
      setSupportWa(data.platformSettings?.supportWa ?? "");
      showToast(
        "success",
        data.platformSettings?.supportWa
          ? "Nomor WhatsApp CS disimpan"
          : "Nomor WhatsApp CS dihapus"
      );
    } catch {
      showToast("error", "Koneksi gagal saat menyimpan nomor WhatsApp CS");
    } finally {
      setSavingWa(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  const stats = useMemo(() => {
    const total = stores.length;
    const active = stores.filter((s) => s.isActive && !isStoreExpired(s)).length;
    const trial = stores.filter(
      (s) => s.isActive && s.plan === "trial" && !isStoreExpired(s)
    ).length;
    const inactiveOrExpired = total - active;
    const totalOrders = stores.reduce((sum, s) => sum + (s.ordersCount ?? 0), 0);
    return { total, active, trial, inactiveOrExpired, totalOrders };
  }, [stores]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stores.filter((s) => {
      const expired = isStoreExpired(s);
      if (statusFilter === "active" && (!s.isActive || expired)) return false;
      if (statusFilter === "trial" && (!s.isActive || s.plan !== "trial" || expired)) {
        return false;
      }
      if (statusFilter === "inactive" && s.isActive && !expired) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.ownerName ?? "").toLowerCase().includes(q) ||
        (s.ownerUsername ?? "").toLowerCase().includes(q) ||
        (s.ownerEmail ?? "").toLowerCase().includes(q)
      );
    });
  }, [stores, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-slate-900 text-sm sm:text-base truncate">
                  Panel Super Admin
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-bold uppercase tracking-wider">
                  SaaS
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">
                {user.name} (@{user.username})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/admin"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Admin #1</span>
            </Link>
            <Link
              href="/pos"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
              <span>POS #1</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                setOwnPwError("");
                setShowOwnPwModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Ganti Password</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs font-semibold text-slate-700 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          className="fixed bottom-5 right-5 z-50 max-w-sm"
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
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">
              Total Warung
            </div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.total}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {stats.totalOrders.toLocaleString("id-ID")} total transaksi
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-emerald-700">
              Warung Aktif
            </div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-emerald-700">
              {stats.active}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Bisa login &amp; transaksi
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-blue-700">
              Masa Trial
            </div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-blue-700">
              {stats.trial}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Potensi upgrade ke Pro
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-red-700">
              Nonaktif / Expired
            </div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-red-700">
              {stats.inactiveOrExpired}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Akses login terkunci
            </div>
          </div>
        </div>

        {/* Support WA Setting Bar */}
        <form
          onSubmit={handleSaveSupportWa}
          className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Phone className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <label
                htmlFor="superadmin-support-wa"
                className="block font-bold text-slate-900 text-sm"
              >
                Nomor WhatsApp CS / Pengelola
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Otomatis ditampilkan pada pesan warung expired/nonaktif dan
                banner pengingat masa aktif.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 sm:w-80">
            <input
              id="superadmin-support-wa"
              type="text"
              maxLength={40}
              value={supportWa}
              onChange={(e) => setSupportWa(e.target.value)}
              placeholder="Contoh: 0812-3456-7890"
              className="flex-1 min-w-0 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
            />
            <button
              type="submit"
              disabled={savingWa}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{savingWa ? "Menyimpan..." : "Simpan"}</span>
            </button>
          </div>
        </form>

        {/* Store Directory Card */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <StoreIcon className="w-4 h-4 text-slate-700" aria-hidden="true" />
              <h2 className="font-bold text-slate-900 text-base">
                Daftar Warung Terdaftar
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari warung, pemilik, email..."
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
                />
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                {(
                  [
                    { key: "all", label: "Semua" },
                    { key: "active", label: "Aktif" },
                    { key: "trial", label: "Trial" },
                    { key: "inactive", label: "Nonaktif/Exp" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.key);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1.5 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                      statusFilter === tab.key
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={refreshStores}
                disabled={refreshing}
                aria-label="Muat ulang daftar warung"
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Muat Ulang</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Warung</th>
                  <th className="py-3 px-4">Pemilik &amp; Email</th>
                  <th className="py-3 px-4 text-right">Aktivitas &amp; Omzet</th>
                  <th className="py-3 px-4">Paket &amp; Masa Aktif</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {paginated.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      Tidak ada warung yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  paginated.map((store) => {
                    const expired = isStoreExpired(store);
                    const daysLeft = getRemainingDays(store.expiresAt);
                    const isLocked = !store.isActive || expired;

                    return (
                      <tr
                        key={store.id}
                        className={`hover:bg-slate-50/70 transition ${
                          isLocked ? "bg-red-50/30" : ""
                        }`}
                      >
                        <td className="py-3.5 px-4 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900">
                              {store.name}
                            </span>
                            {store.isDemo && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                DEMO
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Daftar: {formatDateShortID(store.createdAt.slice(0, 10))}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="font-semibold text-slate-800">
                            {store.ownerName || "—"}
                            {store.ownerUsername && (
                              <span className="ml-1.5 font-mono text-xs font-normal text-slate-500">
                                @{store.ownerUsername}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {store.ownerEmail || "Belum ada email"}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {store.usersCount ?? 0} akun · {store.menusCount ?? 0}{" "}
                            menu
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right align-top">
                          <div className="font-mono font-bold text-xs text-slate-900 tabular-nums">
                            {formatRupiah(store.totalRevenue ?? 0)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {(store.ordersCount ?? 0).toLocaleString("id-ID")}{" "}
                            order
                          </div>
                          <div className="inline-flex items-center justify-end gap-1 text-[11px] text-slate-500 mt-1">
                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {store.lastOrderAt
                                ? formatDateTimeWIB(store.lastOrderAt)
                                : "Belum pernah transaksi"}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!store.isActive ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
                                Nonaktif
                              </span>
                            ) : expired ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
                                Expired
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                Aktif
                              </span>
                            )}

                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                                store.plan === "lifetime"
                                  ? "bg-slate-900 text-white"
                                  : store.plan === "pro"
                                  ? "bg-blue-100 text-blue-900"
                                  : "bg-amber-100 text-amber-900"
                              }`}
                            >
                              {store.plan === "lifetime"
                                ? "Selamanya"
                                : store.plan === "pro"
                                ? "Pro"
                                : "Trial"}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-600 mt-1">
                            {store.expiresAt ? (
                              expired ? (
                                <span className="text-red-700 font-semibold">
                                  Berakhir{" "}
                                  {formatDateShortID(store.expiresAt.slice(0, 10))}
                                </span>
                              ) : (
                                <span
                                  className={
                                    daysLeft !== null && daysLeft <= 5
                                      ? "text-amber-700 font-semibold"
                                      : ""
                                  }
                                >
                                  s/d{" "}
                                  {formatDateShortID(store.expiresAt.slice(0, 10))}{" "}
                                  ({daysLeft} hari lagi)
                                </span>
                              )
                            ) : (
                              <span className="text-slate-500">
                                Tanpa batas waktu
                              </span>
                            )}
                          </div>

                          {!store.isActive && store.suspendReason && (
                            <div className="text-[11px] text-red-700 mt-0.5 italic">
                              Alasan: {store.suspendReason}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right align-top">
                          {store.id === 1 ? (
                            <span className="text-xs text-slate-400 font-medium">
                              Warung Utama
                            </span>
                          ) : (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === store.id}
                                onClick={() => setSubTarget(store)}
                                title="Atur paket & perpanjang masa aktif"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-800 transition cursor-pointer"
                              >
                                <CalendarPlus
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <span>Perpanjang</span>
                              </button>

                              <button
                                type="button"
                                disabled={busyId === store.id}
                                onClick={() => {
                                  setResetOwnerTarget(store);
                                  setResetOwnerPassword("");
                                }}
                                title="Reset password pemilik warung"
                                className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                              >
                                <KeyRound
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              </button>

                              {store.isActive ? (
                                <button
                                  type="button"
                                  disabled={busyId === store.id}
                                  onClick={() => {
                                    setSuspendTarget(store);
                                    setSuspendReason("");
                                  }}
                                  title="Nonaktifkan warung"
                                  className="inline-flex items-center justify-center p-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 transition cursor-pointer"
                                >
                                  <Power
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyId === store.id}
                                  onClick={() =>
                                    patchStore(
                                      store,
                                      { isActive: true, suspendReason: "" },
                                      `Warung "${store.name}" diaktifkan kembali.`
                                    )
                                  }
                                  title="Aktifkan kembali warung"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 transition cursor-pointer"
                                >
                                  <Power
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Aktifkan</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busyId === store.id}
                                onClick={() => setDeleteTarget(store)}
                                title="Hapus warung permanen"
                                className="inline-flex items-center justify-center p-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 transition cursor-pointer"
                              >
                                <Trash2
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {filtered.length > 0 && (
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>
                  Menampilkan{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {(safePage - 1) * pageSize + 1}–
                    {Math.min(safePage * pageSize, filtered.length)}
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {filtered.length}
                  </strong>{" "}
                  warung
                </span>
                <select
                  aria-label="Jumlah warung per halaman"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="rounded-md border border-slate-300 bg-white pl-2.5 pr-7 py-1 text-xs font-semibold text-slate-800"
                >
                  {PAGE_SIZE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt} / hal
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sebelumnya</span>
                </button>
                <span className="px-2 font-mono font-semibold text-slate-800 tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Modal 1: Perpanjang Masa Aktif / Langganan */}
      {subTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setSubTarget(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <CalendarPlus
                  className="w-4 h-4 text-blue-700"
                  aria-hidden="true"
                />
                <span>Perpanjang Langganan</span>
              </div>
              <button
                type="button"
                onClick={() => setSubTarget(null)}
                aria-label="Tutup dialog"
                className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="text-sm text-slate-700">
                Warung:{" "}
                <strong className="text-slate-900">
                  {subTarget.name} (#{subTarget.id})
                </strong>
                <div className="text-xs text-slate-500 mt-0.5">
                  Status saat ini:{" "}
                  <strong className="uppercase">{subTarget.plan}</strong>
                  {subTarget.expiresAt
                    ? ` · berakhir ${formatDateShortID(subTarget.expiresAt.slice(0, 10))}`
                    : " · tanpa batas waktu"}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                <button
                  type="button"
                  disabled={busyId === subTarget.id}
                  onClick={async () => {
                    const ok = await patchStore(
                      subTarget,
                      { extendDays: 30 },
                      `Masa aktif "${subTarget.name}" diperpanjang +30 hari (Pro).`
                    );
                    if (ok) setSubTarget(null);
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-4 py-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-sm font-bold transition cursor-pointer"
                >
                  <span>+30 Hari (Paket Pro)</span>
                  <span className="text-xs font-semibold text-blue-700">
                    1 Bulan
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busyId === subTarget.id}
                  onClick={async () => {
                    const ok = await patchStore(
                      subTarget,
                      { extendDays: 365 },
                      `Masa aktif "${subTarget.name}" diperpanjang +1 tahun (Pro).`
                    );
                    if (ok) setSubTarget(null);
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-4 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-sm font-bold transition cursor-pointer"
                >
                  <span>+365 Hari (Paket Pro)</span>
                  <span className="text-xs font-semibold text-emerald-700">
                    1 Tahun
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busyId === subTarget.id}
                  onClick={async () => {
                    const ok = await patchStore(
                      subTarget,
                      { setLifetime: true },
                      `"${subTarget.name}" diset Aktif Selamanya (Lifetime).`
                    );
                    if (ok) setSubTarget(null);
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-4 py-2.5 rounded-lg border border-slate-300 bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <InfinityIcon className="w-4 h-4" aria-hidden="true" />
                    <span>Aktif Selamanya (Beli Putus)</span>
                  </span>
                  <span className="text-xs text-slate-300">Lifetime</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Perpanjangan otomatis mengaktifkan kembali warung yang sempat
                expired atau nonaktif.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Suspend / Nonaktifkan Warung dengan Alasan */}
      {suspendTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setSuspendTarget(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-950 font-bold text-sm">
                <AlertTriangle
                  className="w-4 h-4 text-amber-700 shrink-0"
                  aria-hidden="true"
                />
                <span>Nonaktifkan Warung?</span>
              </div>
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                aria-label="Tutup dialog"
                className="p-1 rounded-md text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSuspend} className="p-5 space-y-4">
              <p className="text-sm text-slate-700">
                Anda akan menonaktifkan{" "}
                <strong className="text-slate-900">
                  {suspendTarget.name} (#{suspendTarget.id})
                </strong>
                . Semua akun di warung ini langsung logout, sementara data mereka
                tetap tersimpan aman.
              </p>

              <div>
                <label
                  htmlFor="suspend-reason"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Alasan Nonaktif (tampil ke pemilik saat mencoba login)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {SUSPEND_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSuspendReason(preset)}
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition cursor-pointer ${
                        suspendReason === preset
                          ? "bg-slate-900 border-slate-900 text-white"
                          : "bg-white border-slate-300 text-slate-700 hover:border-slate-500"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  id="suspend-reason"
                  type="text"
                  maxLength={200}
                  value={suspendReason}
                  onChange={(e) => setSuspendReason(e.target.value)}
                  placeholder="Opsional, misal: Masa langganan habis"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSuspendTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyId === suspendTarget.id}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {busyId === suspendTarget.id
                    ? "Memproses..."
                    : "Ya, Nonaktifkan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Reset Password Pemilik Warung */}
      {resetOwnerTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setResetOwnerTarget(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <KeyRound className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <span>Reset Password Pemilik</span>
              </div>
              <button
                type="button"
                onClick={() => setResetOwnerTarget(null)}
                aria-label="Tutup dialog"
                className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetOwnerPassword} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Atur password baru untuk Admin utama warung{" "}
                <strong className="text-slate-900">
                  {resetOwnerTarget.name}
                </strong>{" "}
                ({resetOwnerTarget.ownerUsername ? `@${resetOwnerTarget.ownerUsername}` : resetOwnerTarget.ownerName}).
              </p>
              <div>
                <label
                  htmlFor="owner-new-pw"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Password Baru
                </label>
                <input
                  id="owner-new-pw"
                  type="text"
                  minLength={4}
                  maxLength={128}
                  value={resetOwnerPassword}
                  onChange={(e) => setResetOwnerPassword(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetOwnerTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyId === resetOwnerTarget.id}
                  className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-xs font-semibold text-white cursor-pointer"
                >
                  {busyId === resetOwnerTarget.id
                    ? "Menyimpan..."
                    : "Simpan Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: Hapus Warung Permanen */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setDeleteTarget(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-red-900 font-bold text-sm">
                <Trash2 className="w-4 h-4 text-red-700" aria-hidden="true" />
                <span>Hapus Warung Permanen?</span>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                aria-label="Tutup dialog"
                className="p-1 rounded-md text-red-800 hover:bg-red-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm text-slate-700">
              <p>
                Anda akan menghapus permanen{" "}
                <strong className="text-slate-900">
                  {deleteTarget.name} (#{deleteTarget.id})
                </strong>
                .
              </p>
              <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3 leading-relaxed">
                <strong>Peringatan:</strong> Semua akun pengguna, menu, kategori,
                riwayat pesanan, shift, dan log stok milik warung ini akan{" "}
                <strong>terhapus permanen</strong> dan tidak bisa dikembalikan.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyId === deleteTarget.id}
                onClick={handleDeleteStore}
                className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-xs font-semibold text-white cursor-pointer"
              >
                {busyId === deleteTarget.id
                  ? "Menghapus..."
                  : "Ya, Hapus Permanen"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 5: Ganti Password Super Admin */}
      {showOwnPwModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setShowOwnPwModal(false)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <KeyRound className="w-4 h-4 text-slate-800" aria-hidden="true" />
                <span>Ganti Password Super Admin</span>
              </div>
              <button
                type="button"
                onClick={() => setShowOwnPwModal(false)}
                aria-label="Tutup dialog"
                className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={handleChangeOwnPassword}
              noValidate
              className="p-5 space-y-3.5"
            >
              {ownPwError && (
                <div
                  role="alert"
                  className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-800"
                >
                  {ownPwError}
                </div>
              )}
              <div>
                <label
                  htmlFor="sa-cur-pw"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Password Saat Ini
                </label>
                <input
                  id="sa-cur-pw"
                  type="password"
                  value={ownCurrentPw}
                  onChange={(e) => setOwnCurrentPw(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
                />
              </div>
              <div>
                <label
                  htmlFor="sa-new-pw"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Password Baru
                </label>
                <input
                  id="sa-new-pw"
                  type="password"
                  value={ownNewPw}
                  onChange={(e) => setOwnNewPw(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
                />
              </div>
              <div>
                <label
                  htmlFor="sa-confirm-pw"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Konfirmasi Password Baru
                </label>
                <input
                  id="sa-confirm-pw"
                  type="password"
                  value={ownConfirmPw}
                  onChange={(e) => setOwnConfirmPw(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowOwnPwModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingOwnPw}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white cursor-pointer"
                >
                  {savingOwnPw ? "Menyimpan..." : "Simpan Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
