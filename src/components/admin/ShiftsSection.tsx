"use client";

import { useState } from "react";
import {
  Printer,
  Lock,
  FilePenLine,
  RefreshCw,
  AlertTriangle,
  History,
} from "lucide-react";
import { formatDateTimeWIB, formatRupiah } from "@/lib/format";
import { isShiftStale } from "@/lib/shifts";
import type { Shift, StoreSettings } from "@/lib/types";
import { CloseShiftModal } from "../shift/CloseShiftModal";
import { ShiftReportModal } from "../shift/ShiftReportModal";

interface ShiftsSectionProps {
  initialShifts: Shift[];
  settings: StoreSettings;
  onNotify: (type: "success" | "error", message: string) => void;
}

export function ShiftsSection({
  initialShifts,
  settings,
  onNotify,
}: ShiftsSectionProps) {
  const [shifts, setShifts] = useState<Shift[]>(initialShifts);
  const [refreshing, setRefreshing] = useState(false);
  const [forceCloseTarget, setForceCloseTarget] = useState<Shift | null>(null);
  const [reportTarget, setReportTarget] = useState<Shift | null>(null);

  // Admin correction form state
  const [adjustShiftId, setAdjustShiftId] = useState<number | null>(null);
  const [adjustSign, setAdjustSign] = useState<1 | -1>(1);
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [savingAdjust, setSavingAdjust] = useState(false);

  async function reloadShifts() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/shifts?includeHistory=true&limit=50");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.shifts)) setShifts(data.shifts);
      }
    } catch {
      onNotify("error", "Gagal memuat riwayat shift");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAddAdjustment(e: React.FormEvent, shiftId: number) {
    e.preventDefault();
    const raw = Number(adjustAmount.replace(/[^0-9]/g, "")) || 0;
    if (raw <= 0) {
      onNotify("error", "Nominal koreksi harus lebih dari Rp 0");
      return;
    }
    if (adjustReason.trim().length < 3) {
      onNotify("error", "Alasan koreksi minimal 3 karakter");
      return;
    }
    setSavingAdjust(true);
    try {
      const res = await fetch(`/api/shifts/${shiftId}/adjust`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountDelta: adjustSign * raw,
          reason: adjustReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan koreksi");
        return;
      }
      onNotify("success", "Koreksi shift dicatat pada jejak audit");
      setAdjustShiftId(null);
      setAdjustAmount("");
      setAdjustReason("");
      await reloadShifts();
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan koreksi");
    } finally {
      setSavingAdjust(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900 text-base">
            Riwayat Shift &amp; Rekonsiliasi Kas
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Pantau buka/tutup kasir, selisih laci, tutup paksa shift lupa
            ditutup, serta jejak audit koreksi.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={reloadShifts}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          <span>Segarkan</span>
        </button>
      </div>

      {shifts.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 py-14 px-4 text-center">
          <History className="w-8 h-8 mx-auto mb-2 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700">
            Belum ada riwayat shift
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Shift akan tercatat otomatis saat kasir membuka kasir di layar POS.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {shifts.map((shift) => {
            const stale = isShiftStale(shift);
            const expected = shift.expectedCash ?? shift.summary.expectedCash;
            const diff = shift.discrepancy ?? 0;

            return (
              <div
                key={shift.id}
                className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
              >
                {/* Header Row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        Shift #{shift.shiftNumber}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold ${
                          shift.status === "open"
                            ? stale
                              ? "bg-red-100 text-red-800"
                              : "bg-emerald-100 text-emerald-900"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {shift.status === "open"
                          ? stale
                            ? "Buka (Lupa Tutup)"
                            : "Sedang Buka"
                          : shift.forceClosed
                          ? "Tutup Paksa"
                          : "Ditutup"}
                      </span>
                      <span className="text-xs font-semibold text-slate-800">
                        Kasir: {shift.cashierName}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 font-mono">
                      Buka: {formatDateTimeWIB(shift.openedAt)} WIB
                      {shift.closedAt
                        ? ` · Tutup: ${formatDateTimeWIB(shift.closedAt)} WIB${
                            shift.closedByName
                              ? ` (${shift.closedByName})`
                              : ""
                          }`
                        : ""}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {shift.status === "open" ? (
                      <button
                        type="button"
                        onClick={() => setForceCloseTarget(shift)}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Tutup Paksa</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setReportTarget(shift)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Laporan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAdjustShiftId((cur) =>
                              cur === shift.id ? null : shift.id
                            )
                          }
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-800 cursor-pointer"
                        >
                          <FilePenLine className="w-3.5 h-3.5" />
                          <span>Koreksi</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {stale && (
                  <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
                    <span>
                      Shift ini melewati batas hari/jam operasional dan belum
                      ditutup. Gunakan <strong>Tutup Paksa</strong> dengan
                      catatan untuk menguncinya.
                    </span>
                  </div>
                )}

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Total Omzet</div>
                    <div className="font-mono font-bold text-sm text-slate-900 mt-1 tabular-nums">
                      {formatRupiah(shift.summary.totalRevenue)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {shift.summary.totalOrders} order,{" "}
                      {shift.summary.cancelledOrders} batal
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Kas Seharusnya</div>
                    <div className="font-mono font-bold text-sm text-slate-900 mt-1 tabular-nums">
                      {formatRupiah(expected)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Modal {formatRupiah(shift.openingCash)} · Keluar{" "}
                      {formatRupiah(shift.summary.cashOutTotal)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Kas Fisik &amp; Selisih</div>
                    <div className="font-mono font-bold text-sm text-slate-900 mt-1 tabular-nums">
                      {shift.actualCash !== null
                        ? formatRupiah(shift.actualCash)
                        : "Belum tutup"}
                    </div>
                    {shift.status === "closed" && (
                      <div
                        className={`text-[11px] font-mono font-bold mt-0.5 ${
                          diff === 0
                            ? "text-emerald-700"
                            : diff > 0
                            ? "text-blue-700"
                            : "text-red-700"
                        }`}
                      >
                        {diff === 0
                          ? "Pas (Rp 0)"
                          : `${diff > 0 ? "Lebih +" : "Kurang "}${formatRupiah(
                              Math.abs(diff)
                            )}`}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-500">Setoran &amp; Modal Besok</div>
                    <div className="font-mono font-bold text-sm text-slate-900 mt-1 tabular-nums">
                      {shift.depositCash !== null
                        ? formatRupiah(shift.depositCash)
                        : "—"}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Modal besok:{" "}
                      {shift.retainedCash !== null
                        ? formatRupiah(shift.retainedCash)
                        : "—"}
                    </div>
                  </div>
                </div>

                {/* Reconciliation Breakdown (QRIS & Ojol) */}
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono">
                    Tunai: {formatRupiah(shift.summary.cashSales)} (
                    {shift.summary.cashOrders})
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-900 font-mono">
                    QRIS: {formatRupiah(shift.summary.qrisSales)} (
                    {shift.summary.qrisOrders})
                  </span>
                  {shift.summary.platformBreakdown.map((p) => (
                    <span
                      key={p.channel}
                      className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-mono"
                    >
                      {p.channelName}: {formatRupiah(p.revenue)} ({p.orders})
                    </span>
                  ))}
                </div>

                {shift.notes && (
                  <div className="text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
                    <strong>Catatan tutup shift:</strong> {shift.notes}
                  </div>
                )}

                {/* Audit Trail: Adjustments */}
                {shift.adjustments.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Jejak Audit Koreksi ({shift.adjustments.length})
                    </div>
                    {shift.adjustments.map((adj) => (
                      <div
                        key={adj.id}
                        className="text-xs rounded-lg bg-blue-50/60 border border-blue-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-mono font-bold text-blue-900">
                            {adj.amountDelta > 0 ? "+" : "−"}
                            {formatRupiah(Math.abs(adj.amountDelta))}
                          </span>{" "}
                          <span className="text-slate-800">— {adj.reason}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono">
                          {adj.createdByName} · {formatDateTimeWIB(adj.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Admin Adjustment Form */}
                {adjustShiftId === shift.id && (
                  <form
                    onSubmit={(e) => handleAddAdjustment(e, shift.id)}
                    className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
                  >
                    <div className="text-xs font-bold text-slate-900">
                      Tambah Koreksi Audit (angka lama tetap utuh)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={adjustSign}
                        onChange={(e) =>
                          setAdjustSign(Number(e.target.value) as 1 | -1)
                        }
                        aria-label="Arah koreksi"
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900"
                      >
                        <option value={1}>Tambah (+)</option>
                        <option value={-1}>Kurang (−)</option>
                      </select>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={adjustAmount}
                        onChange={(e) => {
                          const d = e.target.value.replace(/[^0-9]/g, "");
                          setAdjustAmount(
                            d ? Number(d).toLocaleString("id-ID") : ""
                          );
                        }}
                        placeholder="Nominal (Rp)"
                        className="w-36 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono font-bold text-slate-900"
                      />
                      <input
                        type="text"
                        maxLength={300}
                        value={adjustReason}
                        onChange={(e) => setAdjustReason(e.target.value)}
                        placeholder="Alasan koreksi (wajib)..."
                        className="flex-1 min-w-[180px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={savingAdjust}
                        className="min-h-[38px] px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                      >
                        {savingAdjust ? "Menyimpan..." : "Simpan Koreksi"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {forceCloseTarget && (
        <CloseShiftModal
          open={true}
          shift={forceCloseTarget}
          hasPendingCart={false}
          blindMode={false}
          forceClose={true}
          onClose={() => setForceCloseTarget(null)}
          onClosed={async (closed) => {
            setForceCloseTarget(null);
            setReportTarget(closed);
            onNotify("success", `Shift #${closed.shiftNumber} ditutup paksa`);
            await reloadShifts();
          }}
          onError={(msg) => onNotify("error", msg)}
        />
      )}

      <ShiftReportModal
        shift={reportTarget}
        settings={settings}
        onClose={() => setReportTarget(null)}
      />
    </div>
  );
}
