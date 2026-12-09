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
} from "lucide-react";
import { formatDateTimeWIB, formatRupiah } from "@/lib/format";
import type { SessionUser, Store } from "@/lib/types";

interface SuperAdminClientProps {
  user: SessionUser;
  initialStores: Store[];
}

export function SuperAdminClient({
  user,
  initialStores,
}: SuperAdminClientProps) {
  const [stores, setStores] = useState<Store[]>(initialStores);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">(
    "all"
  );
  const [refreshing, setRefreshing] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState<Store | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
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

  async function handleToggleActive(store: Store, nextActive: boolean) {
    setTogglingId(store.id);
    try {
      const res = await fetch(`/api/superadmin/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Gagal mengubah status warung");
        return;
      }
      setStores((prev) =>
        prev.map((s) =>
          s.id === store.id ? { ...s, isActive: data.store.isActive } : s
        )
      );
      showToast(
        "success",
        nextActive
          ? `Warung "${store.name}" diaktifkan kembali.`
          : `Warung "${store.name}" dinonaktifkan. Semua akun warung tersebut tidak dapat login.`
      );
      setConfirmDeactivate(null);
    } catch {
      showToast("error", "Koneksi gagal saat mengubah status warung");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  const stats = useMemo(() => {
    const total = stores.length;
    const active = stores.filter((s) => s.isActive).length;
    const inactive = total - active;
    const totalOrders = stores.reduce((sum, s) => sum + (s.ordersCount ?? 0), 0);
    return { total, active, inactive, totalOrders };
  }, [stores]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stores.filter((s) => {
      if (statusFilter === "active" && !s.isActive) return false;
      if (statusFilter === "inactive" && s.isActive) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.ownerName ?? "").toLowerCase().includes(q) ||
        (s.ownerEmail ?? "").toLowerCase().includes(q) ||
        String(s.id) === q
      );
    });
  }, [stores, search, statusFilter]);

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
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Admin #1</span>
            </Link>
            <Link
              href="/pos"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
              <span>POS #1</span>
            </Link>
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
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-emerald-700">
              Warung Aktif
            </div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-emerald-700">
              {stats.active}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-red-700">Nonaktif</div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-red-700">
              {stats.inactive}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">
              Total Transaksi Platform
            </div>
            <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.totalOrders.toLocaleString("id-ID")}
            </div>
          </div>
        </div>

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
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari warung, pemilik, email..."
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
                />
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                {(
                  [
                    { key: "all", label: "Semua" },
                    { key: "active", label: "Aktif" },
                    { key: "inactive", label: "Nonaktif" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`px-2.5 py-1.5 rounded-md font-semibold transition cursor-pointer ${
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
                  <th className="py-3 px-4 text-right">Akun / Menu</th>
                  <th className="py-3 px-4 text-right">Transaksi / Omzet</th>
                  <th className="py-3 px-4">Terdaftar</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      Tidak ada warung yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((store) => (
                    <tr
                      key={store.id}
                      className={`hover:bg-slate-50/70 transition ${
                        !store.isActive ? "bg-red-50/30" : ""
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-400">
                            #{store.id}
                          </span>
                          <span className="font-bold text-slate-900">
                            {store.name}
                          </span>
                          {store.isDemo && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              DEMO
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {store.slug}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">
                          {store.ownerName || "—"}
                        </div>
                        <div className="text-xs text-slate-500">
                          {store.ownerEmail || "Belum ada email"}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        <div>{store.usersCount ?? 0} akun</div>
                        <div className="text-slate-500">
                          {store.menusCount ?? 0} menu
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                        <div className="font-bold text-slate-900">
                          {formatRupiah(store.totalRevenue ?? 0)}
                        </div>
                        <div className="text-slate-500">
                          {(store.ordersCount ?? 0).toLocaleString("id-ID")}{" "}
                          order
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTimeWIB(store.createdAt)}
                      </td>
                      <td className="py-3.5 px-4">
                        {store.isActive ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-50 text-red-800 border border-red-200">
                            Nonaktif
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {store.id === 1 ? (
                          <span className="text-xs text-slate-400 font-medium">
                            Utama
                          </span>
                        ) : store.isActive ? (
                          <button
                            type="button"
                            disabled={togglingId === store.id}
                            onClick={() => setConfirmDeactivate(store)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-800 transition cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Nonaktifkan</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={togglingId === store.id}
                            onClick={() => handleToggleActive(store, true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 transition cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Aktifkan</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Deactivate Confirmation Modal */}
      {confirmDeactivate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setConfirmDeactivate(null)}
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
                <AlertTriangle
                  className="w-4 h-4 text-red-700 shrink-0"
                  aria-hidden="true"
                />
                <span>Nonaktifkan Warung?</span>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeactivate(null)}
                aria-label="Tutup dialog"
                className="p-1 rounded-md text-red-800 hover:bg-red-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm text-slate-700">
              <p>
                Anda akan menonaktifkan{" "}
                <strong className="text-slate-900">
                  {confirmDeactivate.name} (#{confirmDeactivate.id})
                </strong>
                .
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Semua akun Admin dan Kasir di warung ini akan langsung keluar
                (logout) dan tidak dapat masuk sampai Anda mengaktifkannya
                kembali. Data transaksi dan menu mereka tetap tersimpan aman.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeactivate(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={togglingId === confirmDeactivate.id}
                onClick={() => handleToggleActive(confirmDeactivate, false)}
                className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-xs font-semibold text-white cursor-pointer"
              >
                {togglingId === confirmDeactivate.id
                  ? "Memproses..."
                  : "Ya, Nonaktifkan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
