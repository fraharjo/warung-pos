"use client";

import { useEffect, useState } from "react";
import { X, ChevronDown, ChevronUp, AlertTriangle, Eye } from "lucide-react";
import { formatDateShortID, formatRupiah, formatTimeWIB, toWIBDateKey } from "@/lib/format";
import { CASH_DENOMINATIONS } from "@/lib/shifts";
import type { Shift } from "@/lib/types";

interface CloseShiftModalProps {
  open: boolean;
  shift: Shift;
  hasPendingCart: boolean;
  blindMode: boolean;
  forceClose?: boolean;
  onClose: () => void;
  onClosed: (closedShift: Shift) => void;
  onError: (msg: string) => void;
}

export function CloseShiftModal({
  open,
  shift,
  hasPendingCart,
  blindMode,
  forceClose = false,
  onClose,
  onClosed,
  onError,
}: CloseShiftModalProps) {
  const [actualInput, setActualInput] = useState("");
  const [retainedInput, setRetainedInput] = useState("");
  const [notes, setNotes] = useState("");
  const [showDenoms, setShowDenoms] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, number>>({});
  const [blindRevealed, setBlindRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setActualInput("");
      setRetainedInput(shift.openingCash.toLocaleString("id-ID"));
      setNotes("");
      setShowDenoms(false);
      setDenomCounts({});
      setBlindRevealed(!blindMode);
    }
  }, [open, shift.openingCash, blindMode]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const { summary } = shift;
  const parsedActual = Number(actualInput.replace(/[^0-9]/g, "")) || 0;
  const hasEnteredActual = actualInput.trim().length > 0;
  const parsedRetained = Number(retainedInput.replace(/[^0-9]/g, "")) || 0;
  const discrepancy = parsedActual - summary.expectedCash;
  const depositCash = Math.max(0, parsedActual - parsedRetained);

  const showExpected = !blindMode || blindRevealed;
  const needsNote = (showExpected && hasEnteredActual && discrepancy !== 0) || forceClose;
  const retainedExceedsActual =
    showExpected && hasEnteredActual && parsedRetained > parsedActual;

  function updateDenom(denom: number, count: number) {
    const safe = Math.max(0, Math.min(9999, count));
    const next = { ...denomCounts, [denom]: safe };
    setDenomCounts(next);
    const total = CASH_DENOMINATIONS.reduce(
      (sum, d) => sum + d * (next[d] ?? 0),
      0
    );
    setActualInput(total > 0 ? total.toLocaleString("id-ID") : "0");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (hasPendingCart && !forceClose) {
      onError("Selesaikan atau kosongkan keranjang aktif terlebih dahulu");
      return;
    }
    if (!hasEnteredActual) {
      onError("Isi jumlah uang fisik di laci terlebih dahulu");
      return;
    }
    if (blindMode && !blindRevealed) {
      if (parsedRetained > parsedActual) {
        setRetainedInput(
          parsedActual > 0 ? parsedActual.toLocaleString("id-ID") : "0"
        );
      }
      setBlindRevealed(true);
      return;
    }
    if (retainedExceedsActual) {
      onError("Modal besok tidak boleh melebihi uang fisik di laci");
      return;
    }
    if (needsNote && !notes.trim()) {
      onError(
        forceClose
          ? "Catatan wajib diisi saat menutup paksa shift"
          : "Catatan penyebab selisih wajib diisi"
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/shifts/${shift.id}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actualCash: parsedActual,
          retainedCash: parsedRetained,
          notes: notes.trim(),
          forceClose,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || "Gagal menutup kasir");
        return;
      }
      onClosed(data.shift);
    } catch {
      onError("Koneksi gagal saat menutup kasir");
    } finally {
      setSubmitting(false);
    }
  }

  const nowIso = new Date().toISOString();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-shift-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2
              id="close-shift-title"
              className="text-base font-bold text-slate-900"
            >
              {forceClose ? "Tutup paksa shift" : "Tutup kasir"}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {shift.cashierName} · {formatTimeWIB(shift.openedAt)} –{" "}
              {formatTimeWIB(nowIso)} · {formatDateShortID(toWIBDateKey(nowIso))}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup modal"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {hasPendingCart && !forceClose && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-3 flex items-start gap-2.5 text-xs text-red-800"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
              <span>
                <strong>Masih ada pesanan menggantung di keranjang.</strong>{" "}
                Selesaikan pembayaran atau kosongkan keranjang terlebih dahulu
                sebelum menutup kasir.
              </span>
            </div>
          )}

          {/* Ringkasan Shift & Expected Cash Box (hidden until revealed in Blind Mode) */}
          {showExpected ? (
            <>
              <div className="space-y-2 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Ringkasan Shift · {summary.totalOrders} Order,{" "}
                  {summary.cancelledOrders} Batal
                </div>
                <div className="space-y-1.5 text-slate-700">
                  <div className="flex justify-between">
                    <span>Tunai ({summary.cashOrders})</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatRupiah(summary.cashSales)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>QRIS ({summary.qrisOrders})</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatRupiah(summary.qrisSales)}
                    </span>
                  </div>
                  {summary.platformBreakdown.map((p) => (
                    <div key={p.channel} className="flex justify-between">
                      <span>
                        {p.channelName} ({p.orders})
                      </span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(p.revenue)}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
                    <span>Total omzet</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(summary.totalRevenue)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-1.5 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Kas yang Seharusnya Ada
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Modal awal</span>
                  <span className="font-mono tabular-nums">
                    {formatRupiah(shift.openingCash)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>+ Penjualan tunai</span>
                  <span className="font-mono tabular-nums">
                    {formatRupiah(summary.cashSales)}
                  </span>
                </div>
                {summary.cashInTotal > 0 && (
                  <div className="flex justify-between text-emerald-800">
                    <span>+ Kas masuk</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(summary.cashInTotal)}
                    </span>
                  </div>
                )}
                {summary.cashOutTotal > 0 && (
                  <div className="flex justify-between text-red-700">
                    <span>− Kas keluar ({summary.cashOutCount})</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(summary.cashOutTotal)}
                    </span>
                  </div>
                )}
                {summary.cashRefundCount > 0 && (
                  <div className="flex justify-between text-slate-500 italic">
                    <span>Info: batal tunai ({summary.cashRefundCount})</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(summary.cashRefundTotal)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-extrabold text-slate-900">
                  <span>Seharusnya</span>
                  <span className="font-mono tabular-nums">
                    {formatRupiah(summary.expectedCash)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3.5 text-xs text-amber-950 flex items-start gap-2.5">
              <Eye className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div className="space-y-1">
                <div className="font-bold">
                  Mode Hitung Buta Aktif (Langkah 1 dari 2)
                </div>
                <p className="leading-relaxed">
                  Ringkasan penjualan dan kas seharusnya disembunyikan dulu.
                  Hitung uang fisik di laci, masukkan nominalnya di bawah, lalu
                  klik <strong>Cek selisih</strong>.
                </p>
              </div>
            </div>
          )}

          {/* Physical Cash Input + Denomination Counter */}
          <div className="space-y-2">
            <label
              htmlFor="close-actual-cash"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Uang Fisik di Laci
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="text-base font-bold text-slate-500 absolute left-4 top-1/2 -translate-y-1/2"
              >
                Rp
              </span>
              <input
                id="close-actual-cash"
                type="text"
                inputMode="numeric"
                value={actualInput}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 10);
                  const cleaned = digits.replace(/^0+(?=\d)/, "");
                  setActualInput(
                    cleaned ? Number(cleaned).toLocaleString("id-ID") : ""
                  );
                }}
                placeholder="0"
                className="w-full min-h-[50px] rounded-xl border-2 border-blue-700 pl-12 pr-4 py-2 text-xl font-extrabold font-mono text-slate-900 tabular-nums focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowDenoms((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              <span>Hitung per pecahan</span>
              {showDenoms ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showDenoms && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-2 gap-2">
                {CASH_DENOMINATIONS.map((d) => (
                  <div
                    key={d}
                    className="flex items-center justify-between gap-1.5 bg-white rounded-lg border border-slate-200 px-2.5 py-1.5"
                  >
                    <span className="text-xs font-mono font-bold text-slate-700 tabular-nums">
                      {d >= 1000 ? `${d / 1000}rb` : d}
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-400">×</span>
                      <input
                        type="number"
                        min={0}
                        max={9999}
                        aria-label={`Jumlah pecahan ${d}`}
                        value={denomCounts[d] ?? ""}
                        onChange={(e) =>
                          updateDenom(d, Number(e.target.value) || 0)
                        }
                        placeholder="0"
                        className="w-14 text-right font-mono text-xs font-bold text-slate-900 border border-slate-300 rounded px-1.5 py-1"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Discrepancy Banner */}
          {showExpected && hasEnteredActual && (
            <div
              className={`rounded-xl border px-4 py-3 flex items-center justify-between text-xs font-bold ${
                discrepancy === 0
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : discrepancy > 0
                  ? "bg-blue-50 border-blue-200 text-blue-900"
                  : "bg-red-50 border-red-200 text-red-800"
              }`}
            >
              <span>
                {discrepancy === 0
                  ? "Selisih: pas"
                  : discrepancy > 0
                  ? "Selisih: lebih"
                  : "Selisih: kurang"}
              </span>
              <span className="text-sm font-mono font-extrabold tabular-nums">
                {discrepancy > 0 ? "+" : ""}
                {formatRupiah(Math.abs(discrepancy))}
              </span>
            </div>
          )}

          {/* Discrepancy / Force Close Note */}
          {(needsNote || notes) && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="close-shift-note"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
                >
                  {forceClose
                    ? "Catatan Tutup Paksa (Wajib)"
                    : "Catatan Selisih (Wajib)"}
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {notes.length}/100
                </span>
              </div>
              <input
                id="close-shift-note"
                type="text"
                maxLength={100}
                required={needsNote}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Salah kembalian, ketahuan sore"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
              />
            </div>
          )}

          {/* Retained Cash for Next Shift (shown after reveal in Blind Mode) */}
          {showExpected && (
            <div>
              <label
                htmlFor="close-retained-cash"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5"
              >
                Ditinggal untuk Modal Besok
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="text-sm font-bold text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"
                >
                  Rp
                </span>
                <input
                  id="close-retained-cash"
                  type="text"
                  inputMode="numeric"
                  value={retainedInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 10);
                    const cleaned = digits.replace(/^0+(?=\d)/, "");
                    setRetainedInput(
                      cleaned ? Number(cleaned).toLocaleString("id-ID") : ""
                    );
                  }}
                  placeholder="200.000"
                  className={`w-full min-h-[42px] rounded-xl border pl-10 pr-4 py-2 text-sm font-bold font-mono text-slate-900 tabular-nums ${
                    retainedExceedsActual
                      ? "border-red-500"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
              </div>
              {hasEnteredActual && (
                <p
                  className={`text-xs mt-1.5 ${
                    retainedExceedsActual ? "text-red-700 font-semibold" : "text-slate-600"
                  }`}
                >
                  {retainedExceedsActual
                    ? "Tidak boleh melebihi uang fisik di laci."
                    : `Disetor ke pemilik: ${formatRupiah(depositCash)}`}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-sm font-semibold text-slate-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={
              submitting ||
              (hasPendingCart && !forceClose) ||
              !hasEnteredActual ||
              retainedExceedsActual
            }
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-bold cursor-pointer"
          >
            {submitting
              ? "Menutup shift..."
              : blindMode && !blindRevealed
              ? "Cek selisih"
              : "Tutup kasir & cetak laporan"}
          </button>
        </div>
      </form>
    </div>
  );
}
