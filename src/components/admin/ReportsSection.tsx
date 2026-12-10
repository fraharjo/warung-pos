"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
  QrCode,
  Calendar,
  RefreshCw,
  AlertCircle,
  Download,
  Mail,
  Send,
  X,
  TrendingUp,
  TrendingDown,
  Clock,
} from "lucide-react";
import {
  CATEGORY_LABELS,
  formatDateShortID,
  formatRupiah,
  getDaysAgoWIB,
  getMonthStartWIB,
  getTodayWIB,
} from "@/lib/format";
import type { CategoryItem, SalesReport } from "@/lib/types";

interface ReportsSectionProps {
  initialReport: SalesReport;
  categories?: CategoryItem[];
  enableStock?: boolean;
  defaultEmail?: string;
  onNotify?: (type: "success" | "error", message: string) => void;
}

function formatCompactRupiah(amount: number): string {
  if (amount >= 1_000_000) {
    const jt = amount / 1_000_000;
    return `Rp ${jt % 1 === 0 ? jt.toFixed(0) : jt.toFixed(1).replace(".", ",")}jt`;
  }
  if (amount >= 1_000) {
    return `Rp ${Math.round(amount / 1_000)}rb`;
  }
  return `Rp ${amount}`;
}

function formatDayTick(yyyyMmDd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd);
  if (!match) return yyyyMmDd;
  return `${Number(match[3])}/${Number(match[2])}`;
}

export function ReportsSection({
  initialReport,
  categories = [],
  enableStock = true,
  defaultEmail = "",
  onNotify,
}: ReportsSectionProps) {
  const categoryNameMap = Object.fromEntries(
    categories.map((c) => [c.slug, c.name])
  );
  function getCategoryLabel(slug: string): string {
    return categoryNameMap[slug] || CATEGORY_LABELS[slug] || slug;
  }
  const [report, setReport] = useState<SalesReport>(initialReport);
  const [dateFrom, setDateFrom] = useState(initialReport.dateFrom);
  const [dateTo, setDateTo] = useState(initialReport.dateTo);
  const [loading, setLoading] = useState(false);
  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailTo, setEmailTo] = useState(defaultEmail);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailError, setEmailError] = useState("");

  useEffect(() => {
    fetch(
      `/api/reports?dateFrom=${encodeURIComponent(
        initialReport.dateFrom
      )}&dateTo=${encodeURIComponent(initialReport.dateTo)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.report) setReport(d.report);
      })
      .catch(() => {});
  }, [initialReport.dateFrom, initialReport.dateTo]);

  async function fetchReport(from: string, to: string) {
    if (from && to && to < from) {
      onNotify?.(
        "error",
        "Tanggal akhir tidak boleh lebih awal dari tanggal mulai"
      );
      return;
    }
    setLoading(true);
    setDateFrom(from);
    setDateTo(to);
    try {
      const res = await fetch(
        `/api/reports?dateFrom=${encodeURIComponent(from)}&dateTo=${encodeURIComponent(to)}`
      );
      if (!res.ok) {
        onNotify?.("error", "Gagal memuat laporan penjualan");
        return;
      }
      const data = await res.json();
      setReport(data.report);
    } catch {
      onNotify?.("error", "Koneksi gagal saat memuat laporan");
    } finally {
      setLoading(false);
    }
  }

  const today = getTodayWIB();
  const yesterday = getDaysAgoWIB(1);
  const monthStart = getMonthStartWIB();
  const isInvalidDateRange = Boolean(dateFrom && dateTo && dateTo < dateFrom);
  const maxDailyRevenue = Math.max(
    1,
    ...report.dailyBreakdown.map((d) => d.revenue)
  );
  const avgDailyRevenue =
    report.dailyBreakdown.length > 0
      ? Math.round(
          report.dailyBreakdown.reduce((sum, d) => sum + d.revenue, 0) /
            report.dailyBreakdown.length
        )
      : 0;
  const peakDay =
    report.dailyBreakdown.length > 0
      ? report.dailyBreakdown.reduce((best, cur) =>
          cur.revenue > best.revenue ? cur : best
        )
      : null;
  const activeDay =
    report.dailyBreakdown.find((d) => d.date === selectedDayDate) ??
    peakDay ??
    report.dailyBreakdown[report.dailyBreakdown.length - 1] ??
    null;
  const periodLabel =
    report.dateFrom === report.dateTo
      ? formatDateShortID(report.dateFrom)
      : `${formatDateShortID(report.dateFrom)} – ${formatDateShortID(report.dateTo)}`;
  const prevPeriodLabel =
    report.previousPeriod.dateFrom === report.previousPeriod.dateTo
      ? formatDateShortID(report.previousPeriod.dateFrom)
      : `${formatDateShortID(report.previousPeriod.dateFrom)} – ${formatDateShortID(
          report.previousPeriod.dateTo
        )}`;

  const directTotalRevenue = report.cashRevenue + report.qrisRevenue;
  const cashPct =
    directTotalRevenue > 0
      ? Math.round((report.cashRevenue / directTotalRevenue) * 100)
      : 0;
  const qrisPct = directTotalRevenue > 0 ? 100 - cashPct : 0;

  function escapeCsvCell(value: string | number): string {
    const str = String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function handleExportCsv() {
    const rows: Array<Array<string | number>> = [];
    rows.push(["Laporan Penjualan", periodLabel]);
    rows.push([]);
    rows.push(["RINGKASAN"]);
    rows.push(["Metrik", "Nilai"]);
    rows.push(["Total Omzet Kotor", report.totalRevenue]);
    rows.push(["Total Komisi Ojol", report.totalCommission]);
    rows.push(["Omzet Bersih", report.netRevenue]);
    rows.push(["Total Modal (HPP)", report.totalCost ?? 0]);
    rows.push(["Estimasi Laba Kotor", report.grossProfit ?? report.netRevenue]);
    rows.push([
      "Margin Laba Kotor (%)",
      report.grossMarginPct !== null && report.grossMarginPct !== undefined
        ? `${report.grossMarginPct}%`
        : "-",
    ]);
    rows.push(["Total Pesanan Selesai", report.totalOrders]);
    rows.push(["Pesanan Dibatalkan", report.cancelledOrders]);
    rows.push(["Rata-rata Nilai per Order", report.averageOrderValue]);
    rows.push([
      "Jam Tersibuk (WIB)",
      report.busiestHour
        ? `${report.busiestHour.label} (${report.busiestHour.orders} order)`
        : "-",
    ]);
    rows.push(["Tunai (Rp)", report.cashRevenue]);
    rows.push(["Tunai (Order)", report.cashOrders]);
    rows.push(["QRIS (Rp)", report.qrisRevenue]);
    rows.push(["QRIS (Order)", report.qrisOrders]);
    rows.push([]);
    rows.push(["PENJUALAN PER SUMBER"]);
    rows.push(["Sumber", "Order", "Omzet Kotor", "Komisi", "Bersih"]);
    for (const c of report.channelBreakdown) {
      rows.push([c.channelName, c.orders, c.revenue, c.commission, c.net]);
    }
    rows.push([]);
    rows.push(["REKAP PER MENU"]);
    rows.push([
      "Menu",
      "Kategori",
      "Terjual",
      "Sisa Stok",
      "Total Penjualan",
      "Total Modal (HPP)",
      "Laba Kotor",
    ]);
    for (const m of report.menuSales) {
      rows.push([
        m.menuName,
        getCategoryLabel(m.category),
        m.quantitySold,
        m.trackStock ? m.currentStock : "-",
        m.totalRevenue,
        m.totalCost ?? 0,
        m.grossProfit ?? m.totalRevenue,
      ]);
    }
    if (report.dailyBreakdown.length > 0) {
      rows.push([]);
      rows.push(["TREN HARIAN"]);
      rows.push(["Tanggal", "Transaksi", "Omzet"]);
      for (const d of report.dailyBreakdown) {
        rows.push([d.date, d.orders, d.revenue]);
      }
    }

    const csv =
      "\uFEFF" +
      rows.map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `laporan-penjualan-${report.dateFrom}_${report.dateTo}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify?.("success", "Laporan CSV berhasil diunduh");
  }

  async function handleSendEmail(e: React.FormEvent) {
    e.preventDefault();
    setEmailError("");
    const trimmed = emailTo.trim().toLowerCase();
    if (!trimmed) {
      setEmailError(
        "Masukkan email tujuan, atau simpan email Anda terlebih dahulu di Pengaturan → Pengguna."
      );
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError("Format alamat email tidak valid.");
      return;
    }
    setSendingEmail(true);
    try {
      const res = await fetch("/api/reports/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateFrom: report.dateFrom,
          dateTo: report.dateTo,
          toEmail: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEmailError(data.error || "Gagal mengirim laporan via email");
        return;
      }
      onNotify?.("success", data.message || `Laporan dikirim ke ${trimmed}`);
      setShowEmailModal(false);
    } catch {
      setEmailError("Koneksi gagal saat mengirim email.");
    } finally {
      setSendingEmail(false);
    }
  }

  function renderDeltaBadge(pct: number | null, prevValueText: string) {
    if (pct === null) {
      return (
        <span className="inline-flex items-center text-[11px] font-medium text-slate-500">
          Periode lalu ({prevPeriodLabel}): {prevValueText}
        </span>
      );
    }
    const isUp = pct > 0;
    const isFlat = pct === 0;
    const formatted = `${isUp ? "+" : ""}${pct.toFixed(1).replace(".", ",")}%`;
    return (
      <span
        title={`Periode sebelumnya (${prevPeriodLabel}): ${prevValueText}`}
        className={`inline-flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
          isFlat
            ? "bg-slate-100 text-slate-700"
            : isUp
            ? "bg-emerald-50 text-emerald-800"
            : "bg-red-50 text-red-700"
        }`}
      >
        {!isFlat &&
          (isUp ? (
            <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />
          ) : (
            <TrendingDown className="w-3 h-3 shrink-0" aria-hidden="true" />
          ))}
        <span>{formatted}</span>
        <span className="font-normal text-slate-600">vs lalu</span>
      </span>
    );
  }

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fetchReport(today, today)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                dateFrom === today && dateTo === today
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 text-slate-800 hover:bg-slate-200"
              }`}
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => fetchReport(yesterday, yesterday)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                dateFrom === yesterday && dateTo === yesterday
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 text-slate-800 hover:bg-slate-200"
              }`}
            >
              Kemarin
            </button>
            <button
              type="button"
              onClick={() => fetchReport(getDaysAgoWIB(6), today)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                dateFrom === getDaysAgoWIB(6) && dateTo === today
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 text-slate-800 hover:bg-slate-200"
              }`}
            >
              7 Hari
            </button>
            <button
              type="button"
              onClick={() => fetchReport(monthStart, today)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                dateFrom === monthStart && dateTo === today && monthStart !== today
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 text-slate-800 hover:bg-slate-200"
              }`}
            >
              Bulan Ini
            </button>
            <button
              type="button"
              onClick={() => fetchReport(getDaysAgoWIB(29), today)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                dateFrom === getDaysAgoWIB(29) && dateTo === today
                  ? "bg-blue-700 text-white"
                  : "bg-slate-100 text-slate-800 hover:bg-slate-200"
              }`}
            >
              30 Hari
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-500 hidden sm:block" aria-hidden="true" />
            <label htmlFor="report-date-from" className="sr-only">
              Tanggal mulai
            </label>
            <input
              id="report-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
            />
            <span className="text-xs font-medium text-slate-600">s/d</span>
            <label htmlFor="report-date-to" className="sr-only">
              Tanggal selesai
            </label>
            <input
              id="report-date-to"
              type="date"
              min={dateFrom}
              aria-invalid={isInvalidDateRange}
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className={`min-h-[38px] rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 ${
                isInvalidDateRange ? "border-red-600 text-red-900" : "border-slate-300"
              }`}
            />
            <button
              type="button"
              disabled={loading || isInvalidDateRange}
              onClick={() => fetchReport(dateFrom, dateTo)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                loading || isInvalidDateRange
                  ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                  : "bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Terapkan</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEmailError("");
                if (!emailTo && defaultEmail) setEmailTo(defaultEmail);
                setShowEmailModal(true);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Kirim Email</span>
            </button>
          </div>
        </div>

        {isInvalidDateRange && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-800"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>
              Tanggal akhir tidak boleh lebih awal dari tanggal mulai.
            </span>
          </div>
        )}
      </div>

      {/* Estimasi Laba Kotor (HPP) — tampil otomatis jika ada menu yang diisi HPP */}
      {(report.totalCost ?? 0) > 0 && (
        <div className="bg-white rounded-xl border border-emerald-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Estimasi Laba Kotor (HPP)
              </h3>
              <p className="text-xs text-slate-600">
                Dihitung dari Omzet Bersih dikurangi total Harga Modal (HPP) tiap item terjual.
              </p>
            </div>
            {report.grossMarginPct !== null && report.grossMarginPct !== undefined && (
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-lg font-mono text-xs font-bold tabular-nums ${
                  report.grossMarginPct >= 0
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-red-50 text-red-800 border border-red-200"
                }`}
              >
                Margin {report.grossMarginPct}%
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Omzet Bersih</div>
              <div className="font-mono font-bold text-base text-slate-900 tabular-nums mt-0.5">
                {formatRupiah(report.netRevenue)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Total Modal (HPP)</div>
              <div className="font-mono font-bold text-base text-slate-800 tabular-nums mt-0.5">
                {formatRupiah(report.totalCost ?? 0)}
              </div>
            </div>
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-emerald-800">
                Estimasi Laba Kotor
              </div>
              <div
                className={`font-mono font-extrabold text-base tabular-nums mt-0.5 ${
                  (report.grossProfit ?? 0) >= 0 ? "text-emerald-900" : "text-red-700"
                }`}
              >
                {formatRupiah(report.grossProfit ?? 0)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip — Clean Square-style flat bordered summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-semibold text-slate-600">Total Omzet</div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2 tabular-nums">
            {formatRupiah(report.totalRevenue)}
          </div>
          <div className="mt-2">
            {renderDeltaBadge(
              report.previousPeriod.revenueChangePct,
              formatRupiah(report.previousPeriod.totalRevenue)
            )}
          </div>
          {report.totalCommission > 0 && (
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-600">
                Bersih (setelah komisi)
              </span>
              <span className="font-mono font-bold text-emerald-800 tabular-nums">
                {formatRupiah(report.netRevenue)}
              </span>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-semibold text-slate-600">
            Total Pesanan
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2 tabular-nums">
            {report.totalOrders} selesai
          </div>
          <div className="mt-2">
            {renderDeltaBadge(
              report.previousPeriod.ordersChangePct,
              `${report.previousPeriod.totalOrders} order`
            )}
          </div>
          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-600">Rata-rata / order</span>
            <span className="font-mono font-bold text-slate-900 tabular-nums">
              {formatRupiah(report.averageOrderValue)}
            </span>
          </div>
          {report.cancelledOrders > 0 && (
            <div className="text-[11px] text-red-700 font-semibold mt-1">
              {report.cancelledOrders} dibatalkan
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-semibold text-slate-600">
            Jam Tersibuk (WIB)
          </div>
          {report.busiestHour ? (
            <>
              <div className="mt-2 flex items-center gap-2">
                <Clock className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
                <span className="text-2xl font-extrabold font-mono text-slate-900 tabular-nums">
                  {report.busiestHour.label}
                </span>
              </div>
              <div className="text-xs text-slate-600 mt-2 tabular-nums">
                <strong className="font-mono text-slate-900">
                  {report.busiestHour.orders} order
                </strong>{" "}
                •{" "}
                <span className="font-mono font-semibold text-blue-700">
                  {formatRupiah(report.busiestHour.revenue)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{periodLabel}</div>
            </>
          ) : (
            <div className="mt-3 text-xs text-slate-500">
              Belum ada transaksi pada periode {periodLabel}.
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              Tunai vs QRIS
            </span>
            <span className="text-[11px] text-slate-500">Order langsung</span>
          </div>
          <div className="mt-2.5 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-slate-700 text-xs font-semibold">
                <Banknote className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                Tunai ({report.cashOrders})
              </span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {formatRupiah(report.cashRevenue)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-slate-700 text-xs font-semibold">
                <QrCode className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                QRIS ({report.qrisOrders})
              </span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {formatRupiah(report.qrisRevenue)}
              </span>
            </div>
          </div>
          {directTotalRevenue > 0 && (
            <div className="mt-3 space-y-1">
              <div
                className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex"
                aria-hidden="true"
              >
                <div
                  className="bg-emerald-600 h-full"
                  style={{ width: `${cashPct}%` }}
                />
                <div
                  className="bg-blue-600 h-full"
                  style={{ width: `${qrisPct}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] font-mono text-slate-600 tabular-nums">
                <span>Tunai {cashPct}%</span>
                <span>QRIS {qrisPct}%</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Channel Breakdown — shown only when platform (ojol) orders exist */}
      {report.channelBreakdown.some((c) => c.channel !== "direct") && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-bold text-slate-900 text-base">
              Penjualan per Sumber Order
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Omzet kotor, komisi platform, dan estimasi pendapatan bersih pada
              periode {periodLabel}.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-600 text-left">
                  <th className="px-5 py-2.5">Sumber</th>
                  <th className="px-5 py-2.5 text-right">Order</th>
                  <th className="px-5 py-2.5 text-right">Omzet Kotor</th>
                  <th className="px-5 py-2.5 text-right">Komisi</th>
                  <th className="px-5 py-2.5 text-right">Bersih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.channelBreakdown.map((c) => (
                  <tr key={c.channel}>
                    <td className="px-5 py-3 font-semibold text-slate-900">
                      {c.channelName}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-800">
                      {c.orders}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-900">
                      {formatRupiah(c.revenue)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-red-700">
                      {c.commission > 0 ? `−${formatRupiah(c.commission)}` : "—"}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-emerald-800">
                      {formatRupiah(c.net)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="px-5 py-3">Total</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">
                    {report.totalOrders}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">
                    {formatRupiah(report.totalRevenue)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-red-700">
                    {report.totalCommission > 0
                      ? `−${formatRupiah(report.totalCommission)}`
                      : "—"}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-800">
                    {formatRupiah(report.netRevenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Menu Sales Breakdown — Responsive Cards (Mobile) + Table (Desktop) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-bold text-slate-900 text-base">
            Rekap Terjual per Menu
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {enableStock
              ? `Rekap jumlah terjual dan sisa stok tiap menu pada periode ${periodLabel}.`
              : `Rekap jumlah terjual dan omzet tiap menu pada periode ${periodLabel}.`}
          </p>
        </div>

        {/* Mobile Card List (< md) — Zero horizontal clipping */}
        <div className="md:hidden divide-y divide-slate-200">
          {report.menuSales.map((item) => (
            <div key={item.menuId} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900">
                    {item.menuName}
                  </div>
                  <span className="inline-flex items-center mt-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 whitespace-nowrap">
                    {getCategoryLabel(item.category)}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-bold text-sm text-blue-700 tabular-nums">
                    {formatRupiah(item.totalRevenue)}
                  </div>
                  <div className="text-xs font-mono text-slate-700 tabular-nums mt-0.5">
                    Terjual: <strong>{item.quantitySold}</strong>
                  </div>
                  {(item.totalCost ?? 0) > 0 && (
                    <div className="text-[11px] font-mono text-emerald-800 font-semibold tabular-nums mt-0.5">
                      Laba: {formatRupiah(item.grossProfit ?? 0)}
                    </div>
                  )}
                </div>
              </div>

              {enableStock && (
                <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-xs">
                  <span className="text-slate-600">Sisa Stok</span>
                  {item.trackStock ? (
                    <span
                      className={`inline-flex items-center font-mono font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${
                        item.currentStock === 0
                          ? "bg-red-100 text-red-800"
                          : item.currentStock <= 5
                          ? "bg-amber-100 text-amber-900"
                          : "bg-emerald-100 text-emerald-900"
                      }`}
                    >
                      {item.currentStock} ptg
                    </span>
                  ) : (
                    <span className="text-slate-600">Hitung terjual saja</span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs font-semibold text-slate-600 border-b border-slate-200">
                <th className="px-5 py-3">Menu</th>
                <th className="px-5 py-3">Kategori</th>
                <th className="px-5 py-3 text-right">Terjual</th>
                {enableStock && <th className="px-5 py-3 text-right">Sisa Stok</th>}
                <th className="px-5 py-3 text-right">Total Penjualan</th>
                {(report.totalCost ?? 0) > 0 && (
                  <>
                    <th className="px-5 py-3 text-right">Modal (HPP)</th>
                    <th className="px-5 py-3 text-right">Laba Kotor</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {report.menuSales.map((item) => (
                <tr key={item.menuId} className="hover:bg-slate-50">
                  <td className="px-5 py-3.5 font-semibold text-slate-900">
                    {item.menuName}
                  </td>
                  <td className="px-5 py-3.5">
                    <span className="inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 whitespace-nowrap">
                      {getCategoryLabel(item.category)}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                    {item.quantitySold}
                  </td>
                  {enableStock && (
                    <td className="px-5 py-3.5 text-right tabular-nums">
                      {item.trackStock ? (
                        <span
                          className={`inline-flex items-center text-xs font-mono font-bold px-2.5 py-0.5 rounded-md whitespace-nowrap ${
                            item.currentStock === 0
                              ? "bg-red-100 text-red-800"
                              : item.currentStock <= 5
                              ? "bg-amber-100 text-amber-900"
                              : "bg-emerald-100 text-emerald-900"
                          }`}
                        >
                          {item.currentStock} ptg
                        </span>
                      ) : (
                        <span className="text-xs text-slate-600">
                          Hitung terjual saja
                        </span>
                      )}
                    </td>
                  )}
                  <td className="px-5 py-3.5 text-right font-mono font-bold text-blue-700 tabular-nums">
                    {formatRupiah(item.totalRevenue)}
                  </td>
                  {(report.totalCost ?? 0) > 0 && (
                    <>
                      <td className="px-5 py-3.5 text-right font-mono text-slate-600 tabular-nums">
                        {(item.totalCost ?? 0) > 0
                          ? formatRupiah(item.totalCost ?? 0)
                          : "—"}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-bold text-emerald-800 tabular-nums">
                        {(item.totalCost ?? 0) > 0
                          ? formatRupiah(item.grossProfit ?? 0)
                          : "—"}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Day Daily Breakdown — Horizontal Column Bar Chart */}
      {report.dailyBreakdown.length > 1 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 text-base">
                Tren Omzet Harian ({report.dailyBreakdown.length} Hari)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Arahkan kursor atau ketuk batang grafik untuk melihat detail omzet per tanggal.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold tabular-nums">
                Rata-rata/hari:{" "}
                <strong className="font-mono text-slate-900">
                  {formatRupiah(avgDailyRevenue)}
                </strong>
              </span>
              {peakDay && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-900 font-semibold tabular-nums">
                  Tertinggi:{" "}
                  <strong className="font-mono">
                    {formatRupiah(peakDay.revenue)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Selected / Hovered Day Readout Strip */}
            {activeDay && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-700 shrink-0" />
                  <span className="font-bold text-slate-900">
                    {formatDateShortID(activeDay.date)}
                  </span>
                  {peakDay?.date === activeDay.date && (
                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-900 font-semibold text-[11px]">
                      Tertinggi
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-4 tabular-nums">
                  <span className="text-slate-600 font-medium">
                    {activeDay.orders} transaksi
                  </span>
                  <span className="font-mono font-bold text-sm text-blue-700">
                    {formatRupiah(activeDay.revenue)}
                  </span>
                </div>
              </div>
            )}

            {/* Horizontal Chart Area with Y-axis Gridlines */}
            <div className="flex gap-3">
              {/* Y-Axis Labels */}
              <div className="hidden sm:flex flex-col justify-between h-52 pb-6 text-[11px] font-mono text-slate-600 text-right shrink-0 w-16 tabular-nums select-none">
                <span>{formatCompactRupiah(maxDailyRevenue)}</span>
                <span>{formatCompactRupiah(Math.round(maxDailyRevenue / 2))}</span>
                <span>Rp 0</span>
              </div>

              {/* Scrollable Horizontal Columns */}
              <div className="flex-1 min-w-0 overflow-x-auto pb-1">
                <div
                  className="relative"
                  style={{
                    minWidth:
                      report.dailyBreakdown.length > 10
                        ? `${report.dailyBreakdown.length * 32}px`
                        : "100%",
                  }}
                >
                  {/* Subtle Horizontal Gridlines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between"
                  >
                    <div className="border-t border-dashed border-slate-200 w-full" />
                    <div className="border-t border-dashed border-slate-200 w-full" />
                    <div className="border-t border-slate-300 w-full" />
                  </div>

                  {/* Vertical Bars Row */}
                  <div className="relative z-10 flex items-end gap-1.5 sm:gap-2 h-52 pt-1">
                    {report.dailyBreakdown.map((day, idx) => {
                      const heightPct = Math.max(
                        day.revenue > 0 ? 4 : 0,
                        Math.round((day.revenue / maxDailyRevenue) * 100)
                      );
                      const isActive = activeDay?.date === day.date;
                      const isPeak = peakDay?.date === day.date;
                      const showLabel =
                        report.dailyBreakdown.length <= 14 ||
                        idx % 2 === 0 ||
                        idx === report.dailyBreakdown.length - 1;

                      return (
                        <button
                          key={day.date}
                          type="button"
                          onMouseEnter={() => setSelectedDayDate(day.date)}
                          onFocus={() => setSelectedDayDate(day.date)}
                          onClick={() => setSelectedDayDate(day.date)}
                          aria-label={`${formatDateShortID(day.date)}: ${formatRupiah(
                            day.revenue
                          )} (${day.orders} transaksi)`}
                          className="group flex-1 min-w-[24px] h-full flex flex-col items-center justify-end gap-1.5 cursor-pointer focus-visible:outline-blue-700"
                        >
                          <div className="w-full flex-1 flex items-end justify-center px-0.5">
                            <div
                              className={`w-full max-w-[36px] rounded-t-md transition-all ${
                                isActive
                                  ? "bg-blue-700"
                                  : isPeak
                                  ? "bg-blue-600 group-hover:bg-blue-700"
                                  : "bg-blue-500/75 group-hover:bg-blue-700"
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span
                            className={`h-4 text-[10px] font-mono tabular-nums whitespace-nowrap ${
                              isActive
                                ? "font-bold text-blue-700"
                                : "text-slate-600"
                            }`}
                          >
                            {showLabel ? formatDayTick(day.date) : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Send Report via Email Modal */}
      {showEmailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setShowEmailModal(false)}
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
                <Mail className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <span>Kirim Laporan via Email</span>
              </div>
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                aria-label="Tutup modal"
                className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendEmail} noValidate className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Ringkasan penjualan periode{" "}
                <strong className="text-slate-900">
                  {report.dateFrom === report.dateTo
                    ? report.dateFrom
                    : `${report.dateFrom} s/d ${report.dateTo}`}
                </strong>{" "}
                beserta lampiran file CSV akan dikirim ke email tujuan.
              </p>

              {emailError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-950 leading-relaxed"
                >
                  <AlertCircle
                    className="w-4 h-4 shrink-0 mt-0.5 text-amber-700"
                    aria-hidden="true"
                  />
                  <span>{emailError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="report-email-to"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Email Tujuan
                </label>
                <input
                  id="report-email-to"
                  type="email"
                  maxLength={120}
                  value={emailTo}
                  onChange={(e) => {
                    setEmailTo(e.target.value);
                    if (emailError) setEmailError("");
                  }}
                  placeholder="pemilik@email.com"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
                />
                {!defaultEmail && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Tips: simpan email Anda di{" "}
                    <strong>Pengaturan → Pengguna</strong> agar otomatis terisi
                    setiap kali kirim laporan.
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEmailModal(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={sendingEmail}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{sendingEmail ? "Mengirim..." : "Kirim Laporan"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
