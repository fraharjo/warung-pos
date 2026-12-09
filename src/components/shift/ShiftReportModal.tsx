"use client";

import { useEffect, useState } from "react";
import { Printer, X, CheckCircle2 } from "lucide-react";
import { formatDateTimeWIB, formatRupiah } from "@/lib/format";
import type { Shift, StoreSettings } from "@/lib/types";

type PaperWidth = 58 | 80;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function printThermalShiftReport(
  shift: Shift,
  settings: StoreSettings,
  paperWidth: PaperWidth
) {
  const fontSizePx = paperWidth === 58 ? 11 : 12;
  const padX = paperWidth === 58 ? "2.5mm" : "4mm";
  const padY = paperWidth === 58 ? "3mm" : "4mm";
  const { summary } = shift;
  const expected = shift.expectedCash ?? summary.expectedCash;
  const actual = shift.actualCash ?? 0;
  const diff = shift.discrepancy ?? actual - expected;

  const platformRows = summary.platformBreakdown
    .map(
      (p) =>
        `<div class="row"><span>${escapeHtml(p.channelName)} (${p.orders})</span><span>${escapeHtml(formatRupiah(p.revenue))}</span></div>`
    )
    .join("");

  const movRows = shift.movements
    .map(
      (m) =>
        `<div class="row"><span>${m.type === "out" ? "−" : "+"} ${escapeHtml(m.reason)}</span><span>${escapeHtml(formatRupiah(m.amount))}</span></div>`
    )
    .join("");

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Laporan Shift #${shift.shiftNumber}</title>
<style>
  @page { size: ${paperWidth}mm 200mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${paperWidth}mm; background: #fff; color: #000; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: ${fontSizePx}px; line-height: 1.4; }
  .sheet { width: ${paperWidth}mm; padding: ${padY} ${padX}; }
  .center { text-align: center; }
  .bold { font-weight: 700; }
  .divider { border-top: 1px dashed #000; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="center">
      <div class="bold">${escapeHtml(settings.storeName)}</div>
      <div>LAPORAN TUTUP KASIR</div>
    </div>
    <div class="divider"></div>
    <div class="row"><span>Shift</span><span class="bold">#${shift.shiftNumber}</span></div>
    <div class="row"><span>Kasir</span><span>${escapeHtml(shift.cashierName)}</span></div>
    <div class="row"><span>Buka</span><span>${escapeHtml(formatDateTimeWIB(shift.openedAt))}</span></div>
    ${shift.closedAt ? `<div class="row"><span>Tutup</span><span>${escapeHtml(formatDateTimeWIB(shift.closedAt))}</span></div>` : ""}
    ${shift.forceClosed ? `<div class="center bold">*** TUTUP PAKSA ADMIN ***</div>` : ""}
    <div class="divider"></div>
    <div class="bold">PENJUALAN (${summary.totalOrders} order, ${summary.cancelledOrders} batal)</div>
    <div class="row"><span>Tunai (${summary.cashOrders})</span><span>${escapeHtml(formatRupiah(summary.cashSales))}</span></div>
    <div class="row"><span>QRIS (${summary.qrisOrders})</span><span>${escapeHtml(formatRupiah(summary.qrisSales))}</span></div>
    ${platformRows}
    <div class="row bold"><span>Total Omzet</span><span>${escapeHtml(formatRupiah(summary.totalRevenue))}</span></div>
    <div class="divider"></div>
    <div class="bold">REKONSILIASI KAS LACI</div>
    <div class="row"><span>Modal Awal</span><span>${escapeHtml(formatRupiah(shift.openingCash))}</span></div>
    <div class="row"><span>+ Penjualan Tunai</span><span>${escapeHtml(formatRupiah(summary.cashSales))}</span></div>
    ${summary.cashInTotal > 0 ? `<div class="row"><span>+ Kas Masuk</span><span>${escapeHtml(formatRupiah(summary.cashInTotal))}</span></div>` : ""}
    ${summary.cashOutTotal > 0 ? `<div class="row"><span>− Kas Keluar</span><span>${escapeHtml(formatRupiah(summary.cashOutTotal))}</span></div>` : ""}
    <div class="row bold"><span>Kas Seharusnya</span><span>${escapeHtml(formatRupiah(expected))}</span></div>
    <div class="row bold"><span>Kas Fisik</span><span>${escapeHtml(formatRupiah(actual))}</span></div>
    <div class="row bold"><span>Selisih</span><span>${diff > 0 ? "+" : ""}${escapeHtml(formatRupiah(diff))}</span></div>
    <div class="divider"></div>
    <div class="row"><span>Modal Besok</span><span>${escapeHtml(formatRupiah(shift.retainedCash ?? 0))}</span></div>
    <div class="row bold"><span>Disetor Pemilik</span><span>${escapeHtml(formatRupiah(shift.depositCash ?? 0))}</span></div>
    ${movRows ? `<div class="divider"></div><div class="bold">RINCIAN KAS</div>${movRows}` : ""}
    ${shift.notes ? `<div class="divider"></div><div>Catatan: ${escapeHtml(shift.notes)}</div>` : ""}
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = `${paperWidth}mm`;
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    win.focus();
    win.print();
    setTimeout(() => iframe.remove(), 1000);
  }, 150);
}

interface ShiftReportModalProps {
  shift: Shift | null;
  settings: StoreSettings;
  onClose: () => void;
}

export function ShiftReportModal({
  shift,
  settings,
  onClose,
}: ShiftReportModalProps) {
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(58);

  useEffect(() => {
    if (!shift) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shift, onClose]);

  if (!shift) return null;

  const { summary } = shift;
  const expected = shift.expectedCash ?? summary.expectedCash;
  const actual = shift.actualCash ?? 0;
  const diff = shift.discrepancy ?? actual - expected;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-report-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <h2
                id="shift-report-title"
                className="font-bold text-slate-900 text-base"
              >
                Laporan Shift #{shift.shiftNumber}
              </h2>
              <p className="text-xs text-slate-600">
                Kasir: {shift.cashierName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup laporan shift"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-50 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600">Ukuran Kertas</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {([58, 80] as PaperWidth[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setPaperWidth(w)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    paperWidth === w
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {w}mm
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 font-mono text-xs space-y-3">
            <div className="text-center border-b border-dashed border-slate-300 pb-2.5">
              <div className="font-bold text-sm text-slate-900">
                {settings.storeName}
              </div>
              <div className="text-slate-600">LAPORAN TUTUP KASIR</div>
            </div>

            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2.5 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">Kasir</span>
                <span className="font-bold text-slate-900">
                  {shift.cashierName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Buka</span>
                <span>{formatDateTimeWIB(shift.openedAt)}</span>
              </div>
              {shift.closedAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Tutup</span>
                  <span>{formatDateTimeWIB(shift.closedAt)}</span>
                </div>
              )}
            </div>

            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2.5 text-[11px]">
              <div className="font-bold text-slate-800 mb-1">
                PENJUALAN ({summary.totalOrders} order, {summary.cancelledOrders}{" "}
                batal)
              </div>
              <div className="flex justify-between">
                <span>Tunai ({summary.cashOrders})</span>
                <span>{formatRupiah(summary.cashSales)}</span>
              </div>
              <div className="flex justify-between">
                <span>QRIS ({summary.qrisOrders})</span>
                <span>{formatRupiah(summary.qrisSales)}</span>
              </div>
              {summary.platformBreakdown.map((p) => (
                <div key={p.channel} className="flex justify-between">
                  <span>
                    {p.channelName} ({p.orders})
                  </span>
                  <span>{formatRupiah(p.revenue)}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold text-slate-900 pt-1">
                <span>Total Omzet</span>
                <span>{formatRupiah(summary.totalRevenue)}</span>
              </div>
            </div>

            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2.5 text-[11px]">
              <div className="font-bold text-slate-800 mb-1">KAS LACI</div>
              <div className="flex justify-between">
                <span>Modal Awal</span>
                <span>{formatRupiah(shift.openingCash)}</span>
              </div>
              <div className="flex justify-between">
                <span>+ Penjualan Tunai</span>
                <span>{formatRupiah(summary.cashSales)}</span>
              </div>
              {summary.cashInTotal > 0 && (
                <div className="flex justify-between">
                  <span>+ Kas Masuk</span>
                  <span>{formatRupiah(summary.cashInTotal)}</span>
                </div>
              )}
              {summary.cashOutTotal > 0 && (
                <div className="flex justify-between">
                  <span>− Kas Keluar ({summary.cashOutCount})</span>
                  <span>{formatRupiah(summary.cashOutTotal)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-slate-900 pt-1">
                <span>Kas Seharusnya</span>
                <span>{formatRupiah(expected)}</span>
              </div>
              <div className="flex justify-between font-bold text-slate-900">
                <span>Kas Fisik</span>
                <span>{formatRupiah(actual)}</span>
              </div>
              <div
                className={`flex justify-between font-bold ${
                  diff === 0
                    ? "text-emerald-700"
                    : diff > 0
                    ? "text-blue-700"
                    : "text-red-700"
                }`}
              >
                <span>Selisih</span>
                <span>
                  {diff > 0 ? "+" : ""}
                  {formatRupiah(diff)}
                </span>
              </div>
            </div>

            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-600">Modal Besok</span>
                <span className="font-semibold">
                  {formatRupiah(shift.retainedCash ?? 0)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-slate-900">
                <span>Disetor ke Pemilik</span>
                <span>{formatRupiah(shift.depositCash ?? 0)}</span>
              </div>
              {shift.notes && (
                <div className="pt-2 border-t border-dashed border-slate-300 text-slate-700">
                  Catatan: {shift.notes}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 bg-white flex gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => printThermalShiftReport(shift, settings, paperWidth)}
            className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Laporan ({paperWidth}mm)</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-sm font-semibold text-slate-800 cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
