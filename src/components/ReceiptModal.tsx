"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Printer,
  X,
  CheckCircle2,
  Ban,
  Banknote,
  QrCode,
  UtensilsCrossed,
} from "lucide-react";
import { formatDateTimeWIB, formatRupiah, formatTimeWIB } from "@/lib/format";
import { paymentLabel } from "@/lib/channels";
import type { Menu, Order, StoreSettings } from "@/lib/types";

type PaperWidth = 58 | 80;
type PrintMode = "customer" | "kitchen" | "both";
type PreviewTab = "customer" | "kitchen";
const PAPER_WIDTH_STORAGE_KEY = "pos_receipt_paper_width";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getBundleComponentLines(
  menuId: number,
  itemQty: number,
  menuById: Map<number, Menu>
): string[] {
  const menu = menuById.get(menuId);
  const bundleItems = menu?.bundleItems ?? [];
  if (bundleItems.length === 0) return [];
  const lines: string[] = [];
  for (const bi of bundleItems) {
    const comp = menuById.get(bi.menuId);
    if (!comp) continue;
    const totalQty = Math.max(1, bi.quantity) * Math.max(1, itemQty);
    lines.push(totalQty > 1 ? `${totalQty}× ${comp.name}` : comp.name);
  }
  return lines;
}

function buildCustomerReceiptHtml(
  order: Order,
  settings: StoreSettings,
  isCopy: boolean
): string {
  const itemsHtml = order.items
    .map(
      (item) => `
      <div class="item">
        <div class="item-name">${escapeHtml(item.menuName)}</div>
        ${item.notes ? `<div class="sub">  * ${escapeHtml(item.notes)}</div>` : ""}
        <div class="row sub">
          <span>${item.quantity} x ${escapeHtml(formatRupiah(item.price))}</span>
          <span class="bold">${escapeHtml(formatRupiah(item.subtotal))}</span>
        </div>
      </div>`
    )
    .join("");

  return `
    <div class="center">
      <div class="store-name">${escapeHtml(settings.storeName)}</div>
      ${settings.storeAddress ? `<div class="muted">${escapeHtml(settings.storeAddress)}</div>` : ""}
      ${settings.storePhone ? `<div class="muted">Telp: ${escapeHtml(settings.storePhone)}</div>` : ""}
      ${isCopy ? `<div class="copy-badge">*** SALINAN ***</div>` : ""}
    </div>

    <div class="divider"></div>

    <div class="meta">
      <div class="row"><span>No Order</span><span class="bold">${escapeHtml(order.orderNumber)}</span></div>
      <div class="row"><span>Waktu</span><span>${escapeHtml(formatDateTimeWIB(order.createdAt))}</span></div>
      <div class="row"><span>Kasir</span><span>${escapeHtml(order.cashierName)}</span></div>
      <div class="row"><span>Pelanggan</span><span class="bold">${escapeHtml(order.customerName)}</span></div>
      ${order.paymentMethod === "platform" ? `<div class="row"><span>Sumber</span><span class="bold">${escapeHtml(order.channelName)}</span></div>` : ""}
      ${order.paymentMethod === "platform" && order.externalRef ? `<div class="row"><span>No Ref</span><span>${escapeHtml(order.externalRef)}</span></div>` : ""}
      ${order.status === "cancelled" ? `<div class="cancelled">*** DIBATALKAN ***</div>` : ""}
    </div>

    <div class="divider"></div>

    <div>${itemsHtml}</div>

    <div class="divider"></div>

    <div class="meta">
      <div class="row total-row"><span>TOTAL</span><span>${escapeHtml(formatRupiah(order.totalAmount))}</span></div>
      <div class="row"><span>Bayar (${escapeHtml(paymentLabel(order))})</span><span>${escapeHtml(formatRupiah(order.amountPaid))}</span></div>
      ${
        order.paymentMethod === "cash"
          ? `<div class="row bold"><span>Kembali</span><span>${escapeHtml(formatRupiah(order.changeAmount))}</span></div>`
          : ""
      }
    </div>

    ${
      order.notes
        ? `<div class="divider"></div><div class="notes">Catatan: ${escapeHtml(order.notes)}</div>`
        : ""
    }

    <div class="divider"></div>
    <div class="footer">${escapeHtml(settings.receiptFooter || "Terima kasih!")}</div>
  `;
}

function buildKitchenTicketHtml(
  order: Order,
  isCopy: boolean,
  menuById: Map<number, Menu>
): string {
  const channelBadge =
    order.paymentMethod === "platform"
      ? `${order.channelName}${order.externalRef ? ` · ${order.externalRef}` : ""}`
      : order.customerName;

  const itemsHtml = order.items
    .map((item) => {
      const compLines = getBundleComponentLines(
        item.menuId,
        item.quantity,
        menuById
      );
      const compHtml =
        compLines.length > 0
          ? `<div class="kitchen-bundle">${compLines
              .map((line) => `<div>- ${escapeHtml(line)}</div>`)
              .join("")}</div>`
          : "";
      const noteHtml = item.notes
        ? `<div class="kitchen-note">* ${escapeHtml(item.notes)}</div>`
        : "";
      return `
      <div class="kitchen-item">
        <div class="kitchen-item-title">${item.quantity}x ${escapeHtml(item.menuName)}</div>
        ${compHtml}
        ${noteHtml}
      </div>`;
    })
    .join("");

  return `
    <div class="center">
      <div class="kitchen-header">TIKET DAPUR</div>
      ${isCopy ? `<div class="copy-badge">*** SALINAN ***</div>` : ""}
      ${order.status === "cancelled" ? `<div class="cancelled">*** DIBATALKAN ***</div>` : ""}
    </div>

    <div class="divider"></div>

    <div class="meta">
      <div class="row">
        <span class="bold">${escapeHtml(order.orderNumber)}</span>
        <span>${escapeHtml(formatTimeWIB(order.createdAt))} WIB</span>
      </div>
      <div class="kitchen-target">${escapeHtml(channelBadge)}</div>
      ${
        order.paymentMethod === "platform" && order.customerName
          ? `<div class="row"><span>Pelanggan</span><span class="bold">${escapeHtml(order.customerName)}</span></div>`
          : ""
      }
      <div class="row"><span>Kasir</span><span>${escapeHtml(order.cashierName)}</span></div>
    </div>

    <div class="divider"></div>

    <div>${itemsHtml}</div>

    ${
      order.notes
        ? `<div class="divider"></div><div class="kitchen-global-note"><span class="bold">CATATAN ORDER:</span><br/>${escapeHtml(order.notes)}</div>`
        : ""
    }

    <div class="divider"></div>
    <div class="footer muted">Total ${order.items.reduce((sum, it) => sum + it.quantity, 0)} item</div>
  `;
}

const THERMAL_IFRAME_ID = "warung-pos-thermal-print-iframe";

function removeThermalPrintIframe() {
  if (typeof document === "undefined") return;
  const existing = document.getElementById(THERMAL_IFRAME_ID);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
}

function printThermalReceipt(
  order: Order,
  settings: StoreSettings,
  paperWidth: PaperWidth,
  isCopy: boolean,
  mode: PrintMode = "customer",
  menuById: Map<number, Menu> = new Map(),
  onAfterPrint?: () => void
) {
  removeThermalPrintIframe();
  const fontSizePx = paperWidth === 58 ? 11 : 12;
  const padX = paperWidth === 58 ? "2.5mm" : "4mm";
  const padY = paperWidth === 58 ? "3mm" : "4mm";

  const bodyContent =
    mode === "both"
      ? `${buildCustomerReceiptHtml(order, settings, isCopy)}
         <div class="cut-separator"><span>- - - POTONG DI SINI - - -</span></div>
         ${buildKitchenTicketHtml(order, isCopy, menuById)}`
      : mode === "kitchen"
      ? buildKitchenTicketHtml(order, isCopy, menuById)
      : buildCustomerReceiptHtml(order, settings, isCopy);

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>${mode === "kitchen" ? "Tiket Dapur" : "Struk"} ${escapeHtml(order.orderNumber)}</title>
<style id="page-size-style">
  @page { size: ${paperWidth}mm 200mm; margin: 0; }
</style>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${paperWidth}mm;
    background: #ffffff;
    color: #000000;
    font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: ${fontSizePx}px;
    line-height: 1.35;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .receipt {
    width: ${paperWidth}mm;
    padding: ${padY} ${padX};
  }
  .center { text-align: center; }
  .bold { font-weight: 700; }
  .store-name {
    font-size: ${paperWidth === 58 ? 13 : 15}px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .muted { font-size: ${paperWidth === 58 ? 10 : 11}px; }
  .divider {
    border-top: 1px dashed #000000;
    margin: 6px 0;
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 6px;
    font-variant-numeric: tabular-nums;
  }
  .row > span:last-child {
    text-align: right;
    white-space: nowrap;
  }
  .meta { display: flex; flex-direction: column; gap: 2px; font-size: ${paperWidth === 58 ? 10 : 11}px; }
  .item { margin-bottom: 5px; }
  .item:last-child { margin-bottom: 0; }
  .item-name { font-weight: 600; word-break: break-word; overflow-wrap: anywhere; }
  .sub { font-size: ${paperWidth === 58 ? 10 : 11}px; }
  .total-row { font-size: ${paperWidth === 58 ? 12 : 13}px; font-weight: 700; margin-bottom: 2px; }
  .cancelled {
    margin-top: 4px;
    padding: 2px 4px;
    border: 1px solid #000000;
    text-align: center;
    font-weight: 700;
  }
  .copy-badge {
    margin-top: 4px;
    padding: 2px 4px;
    border: 1px dashed #000000;
    text-align: center;
    font-weight: 700;
    letter-spacing: 0.08em;
  }
  .notes { font-size: ${paperWidth === 58 ? 10 : 11}px; word-break: break-word; }
  .footer { margin-top: 6px; text-align: center; font-size: ${paperWidth === 58 ? 10 : 11}px; }
  .cut-separator {
    margin: 14px 0;
    padding: 8px 0;
    border-top: 1px dashed #000000;
    border-bottom: 1px dashed #000000;
    text-align: center;
    font-size: ${paperWidth === 58 ? 9 : 10}px;
    font-weight: 700;
    letter-spacing: 0.08em;
  }
  .kitchen-header {
    display: inline-block;
    border: 2px solid #000000;
    padding: 2px 8px;
    font-size: ${paperWidth === 58 ? 13 : 15}px;
    font-weight: 700;
    letter-spacing: 0.1em;
  }
  .kitchen-target {
    margin-top: 4px;
    padding: 4px 6px;
    background: #000000;
    color: #ffffff;
    text-align: center;
    font-size: ${paperWidth === 58 ? 12 : 13}px;
    font-weight: 700;
    word-break: break-word;
  }
  .kitchen-item { margin-bottom: 7px; }
  .kitchen-item:last-child { margin-bottom: 0; }
  .kitchen-item-title {
    font-size: ${paperWidth === 58 ? 13 : 14}px;
    font-weight: 700;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .kitchen-bundle {
    padding-left: 10px;
    margin-top: 2px;
    font-size: ${paperWidth === 58 ? 10 : 11}px;
  }
  .kitchen-note {
    padding-left: 10px;
    margin-top: 2px;
    font-size: ${paperWidth === 58 ? 11 : 12}px;
    font-weight: 700;
    word-break: break-word;
  }
  .kitchen-global-note {
    font-size: ${paperWidth === 58 ? 11 : 12}px;
    word-break: break-word;
  }
</style>
</head>
<body>
  <div class="receipt" id="thermal-root">
    ${bodyContent}
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.id = THERMAL_IFRAME_ID;
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = `${paperWidth}mm`;
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    removeThermalPrintIframe();
    try {
      window.print();
    } finally {
      onAfterPrint?.();
    }
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  let afterPrintCalled = false;
  const finish = () => {
    if (afterPrintCalled) return;
    afterPrintCalled = true;
    try {
      window.focus();
    } catch {
      // ignore focus errors
    }
    onAfterPrint?.();
  };

  const cleanup = () => {
    finish();
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  win.addEventListener("afterprint", cleanup, { once: true });
  const safetyTimer = setTimeout(cleanup, 15_000);

  requestAnimationFrame(() => {
    try {
      const root = doc.getElementById("thermal-root");
      if (root) {
        const heightPx = root.getBoundingClientRect().height;
        const heightMm = Math.max(60, Math.ceil((heightPx * 25.4) / 96) + 8);
        const pageStyle = doc.getElementById("page-size-style");
        if (pageStyle) {
          pageStyle.textContent = `@page { size: ${paperWidth}mm ${heightMm}mm; margin: 0; }`;
        }
      }
      requestAnimationFrame(() => {
        try {
          win.focus();
          win.print();
        } catch {
          // ignore print errors
        } finally {
          setTimeout(() => {
            clearTimeout(safetyTimer);
            cleanup();
          }, 350);
        }
      });
    } catch {
      clearTimeout(safetyTimer);
      cleanup();
    }
  });
}

interface ReceiptModalProps {
  order: Order | null;
  settings: StoreSettings;
  menus?: Menu[];
  isNewOrder?: boolean;
  onClose: () => void;
}

export function ReceiptModal({
  order,
  settings,
  menus,
  isNewOrder = false,
  onClose,
}: ReceiptModalProps) {
  const titleId = useId();
  const kitchenEnabled = Boolean(settings.enableKitchenTicket);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("customer");
  const [printStep, setPrintStep] = useState<
    "idle" | "customer_done" | "kitchen_only" | "all_done"
  >("idle");
  const [printing, setPrinting] = useState(false);
  const printingRef = useRef(false);
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(() => {
    if (typeof window === "undefined") return 58;
    const saved = window.localStorage.getItem(PAPER_WIDTH_STORAGE_KEY);
    return saved === "80" ? 80 : 58;
  });

  const menuById = useMemo(
    () => new Map((menus ?? []).map((m) => [m.id, m])),
    [menus]
  );

  useEffect(() => {
    if (order) {
      setPreviewTab("customer");
      setPrintStep("idle");
      printingRef.current = false;
      setPrinting(false);
    }
    return () => {
      removeThermalPrintIframe();
    };
  }, [order]);

  const handleClose = useCallback(() => {
    removeThermalPrintIframe();
    printingRef.current = false;
    setPrinting(false);
    onClose();
  }, [onClose]);

  function handlePaperWidthChange(width: PaperWidth) {
    setPaperWidth(width);
    try {
      window.localStorage.setItem(PAPER_WIDTH_STORAGE_KEY, String(width));
    } catch {
      // ignore storage errors
    }
  }

  const handlePrintCustomer = useCallback(() => {
    if (!order || printingRef.current) return;
    printingRef.current = true;
    setPrinting(true);
    printThermalReceipt(
      order,
      settings,
      paperWidth,
      !isNewOrder,
      "customer",
      menuById,
      () => {
        printingRef.current = false;
        setPrinting(false);
        if (kitchenEnabled && isNewOrder) {
          setPrintStep((prev) =>
            prev === "kitchen_only" || prev === "all_done"
              ? "all_done"
              : "customer_done"
          );
          setPreviewTab("kitchen");
        }
      }
    );
  }, [order, settings, paperWidth, isNewOrder, kitchenEnabled, menuById]);

  const handlePrintKitchen = useCallback(() => {
    if (!order || printingRef.current) return;
    printingRef.current = true;
    setPrinting(true);
    const isKitchenCopy =
      !isNewOrder || printStep === "all_done" || printStep === "kitchen_only";
    printThermalReceipt(
      order,
      settings,
      paperWidth,
      isKitchenCopy,
      "kitchen",
      menuById,
      () => {
        printingRef.current = false;
        setPrinting(false);
        if (kitchenEnabled && isNewOrder) {
          setPrintStep((prev) =>
            prev === "customer_done" || prev === "all_done"
              ? "all_done"
              : "kitchen_only"
          );
        }
      }
    );
  }, [order, settings, paperWidth, isNewOrder, kitchenEnabled, printStep, menuById]);

  const handlePrint = useCallback(() => {
    if (!order) return;
    if (kitchenEnabled && isNewOrder && printStep === "customer_done") {
      handlePrintKitchen();
      return;
    }
    handlePrintCustomer();
  }, [
    order,
    kitchenEnabled,
    isNewOrder,
    printStep,
    handlePrintKitchen,
    handlePrintCustomer,
  ]);

  useEffect(() => {
    if (!order) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !isNewOrder) {
        handleClose();
      } else if (
        (e.key === "p" || e.key === "P") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          handlePrint();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [order, isNewOrder, handleClose, handlePrint]);

  if (!order) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
      onClick={() => {
        if (!isNewOrder) handleClose();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md max-h-[90vh] flex flex-col bg-white rounded-xl shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header (non-printed) */}
        <div
          className={`shrink-0 flex items-center justify-between px-5 py-3.5 border-b ${
            order.status === "cancelled"
              ? "bg-red-50 border-red-200"
              : isNewOrder
              ? "bg-emerald-50 border-emerald-200"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {order.status === "cancelled" ? (
              <>
                <Ban className="w-5 h-5 text-red-700 shrink-0" aria-hidden="true" />
                <h2 id={titleId} className="font-bold text-sm text-red-900 truncate">
                  Pesanan Dibatalkan
                </h2>
              </>
            ) : isNewOrder ? (
              <>
                <CheckCircle2
                  className="w-5 h-5 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <h2
                  id={titleId}
                  className="font-bold text-sm text-emerald-900 truncate"
                >
                  Pembayaran Berhasil — {order.orderNumber}
                </h2>
              </>
            ) : (
              <h2 id={titleId} className="font-bold text-sm text-slate-900 truncate">
                Struk Pesanan — {order.orderNumber}
              </h2>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition cursor-pointer shrink-0"
            aria-label="Tutup struk"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* High-Visibility Hero Change / Payment Banner for New Orders */}
        {isNewOrder && order.status === "completed" && (
          <div className="shrink-0 px-5 pt-4 pb-2 bg-white">
            {order.paymentMethod === "cash" ? (
              <div className="receipt-hero-settle rounded-xl bg-slate-900 text-white p-4">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Banknote className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    Kembalian Tunai
                  </span>
                  <span className="font-mono tabular-nums">
                    Bayar {formatRupiah(order.amountPaid)}
                  </span>
                </div>
                <div className="mt-1.5 text-3xl font-extrabold font-mono tracking-tight tabular-nums text-emerald-400">
                  {formatRupiah(order.changeAmount)}
                </div>
                <div className="mt-1 text-xs text-slate-300 font-mono tabular-nums">
                  Total belanja {formatRupiah(order.totalAmount)}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-900 text-white p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <QrCode className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    {order.paymentMethod === "platform"
                      ? `Order ${order.channelName}`
                      : "Lunas via QRIS"}
                  </div>
                  <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-white">
                    {formatRupiah(order.totalAmount)}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-xs font-bold whitespace-nowrap">
                  TERBAYAR
                </span>
              </div>
            )}
          </div>
        )}

        {/* Printable Thermal Receipt Preview */}
        <div className="flex-1 min-h-0 p-4 sm:p-5 bg-slate-50 overflow-y-auto space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            {kitchenEnabled ? (
              <div
                role="tablist"
                aria-label="Pilih tampilan struk"
                className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === "customer"}
                  onClick={() => setPreviewTab("customer")}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                    previewTab === "customer"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Struk
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === "kitchen"}
                  onClick={() => setPreviewTab("kitchen")}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                    previewTab === "kitchen"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Tiket Dapur
                </button>
              </div>
            ) : (
              <span className="font-semibold text-slate-600">
                Ukuran Kertas Termal
              </span>
            )}
            <div
              role="group"
              aria-label="Pilih ukuran kertas termal"
              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            >
              {([58, 80] as PaperWidth[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => handlePaperWidthChange(w)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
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

          {kitchenEnabled && previewTab === "kitchen" ? (
            <div
              className={`mx-auto bg-white border border-dashed border-slate-300 rounded-lg p-4 font-mono text-xs text-slate-900 transition-all ${
                paperWidth === 58 ? "max-w-[270px]" : "max-w-[350px]"
              }`}
            >
              <div className="text-center pb-2.5 border-b border-dashed border-slate-300">
                <div className="inline-block border-2 border-slate-900 px-2.5 py-0.5 font-bold text-sm tracking-widest text-slate-900">
                  TIKET DAPUR
                </div>
                {!isNewOrder && (
                  <div className="mt-2 inline-block px-2.5 py-0.5 rounded border border-dashed border-slate-500 text-[11px] font-bold tracking-widest text-slate-800">
                    *** SALINAN ***
                  </div>
                )}
                {order.status === "cancelled" && (
                  <div className="text-center font-bold text-red-700 border border-red-400 rounded py-0.5 mt-2">
                    *** DIBATALKAN ***
                  </div>
                )}
              </div>

              <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1.5 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {order.orderNumber}
                  </span>
                  <span>{formatTimeWIB(order.createdAt)} WIB</span>
                </div>
                <div className="rounded bg-slate-900 text-white text-center font-bold py-1 px-2 text-xs">
                  {order.paymentMethod === "platform"
                    ? `${order.channelName}${order.externalRef ? ` · ${order.externalRef}` : ""}`
                    : order.customerName}
                </div>
                {order.paymentMethod === "platform" && order.customerName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Pelanggan</span>
                    <span className="font-semibold text-slate-900">
                      {order.customerName}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Kasir</span>
                  <span>{order.cashierName}</span>
                </div>
              </div>

              <div className="py-2.5 border-b border-dashed border-slate-300 space-y-2.5">
                {order.items.map((item) => {
                  const compLines = getBundleComponentLines(
                    item.menuId,
                    item.quantity,
                    menuById
                  );
                  return (
                    <div key={item.id}>
                      <div className="font-bold text-sm text-slate-900 leading-snug">
                        {item.quantity}× {item.menuName}
                      </div>
                      {compLines.length > 0 && (
                        <div className="pl-3 mt-0.5 space-y-0.5 text-[11px] text-slate-700">
                          {compLines.map((line, i) => (
                            <div key={i}>- {line}</div>
                          ))}
                        </div>
                      )}
                      {item.notes && (
                        <div className="pl-3 mt-0.5 text-xs font-bold text-slate-900">
                          * {item.notes}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {order.notes && (
                <div className="py-2 border-b border-dashed border-slate-300 text-xs">
                  <div className="font-bold text-slate-900">CATATAN ORDER:</div>
                  <div className="text-slate-900">{order.notes}</div>
                </div>
              )}

              <div className="pt-2.5 text-center text-[11px] text-slate-600">
                Total {order.items.reduce((sum, it) => sum + it.quantity, 0)} item
              </div>
            </div>
          ) : (
            <div
              id="receipt-printable"
              className={`mx-auto bg-white border border-dashed border-slate-300 rounded-lg p-4 font-mono text-xs text-slate-900 transition-all ${
                paperWidth === 58 ? "max-w-[270px]" : "max-w-[350px]"
              }`}
            >
            {/* Store Header */}
            <div className="text-center pb-3 border-b border-dashed border-slate-300">
              <div className="font-bold text-sm uppercase tracking-wide text-slate-900">
                {settings.storeName}
              </div>
              {settings.storeAddress && (
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {settings.storeAddress}
                </div>
              )}
              {settings.storePhone && (
                <div className="text-[11px] text-slate-600">
                  Telp: {settings.storePhone}
                </div>
              )}
              {!isNewOrder && (
                <div className="mt-2 inline-block px-2.5 py-0.5 rounded border border-dashed border-slate-500 text-[11px] font-bold tracking-widest text-slate-800">
                  *** SALINAN ***
                </div>
              )}
            </div>

            {/* Order Metadata */}
            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">No Order</span>
                <span className="font-semibold text-slate-900">
                  {order.orderNumber}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Waktu</span>
                <span>{formatDateTimeWIB(order.createdAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Kasir</span>
                <span>{order.cashierName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Pelanggan</span>
                <span className="font-semibold text-slate-900">
                  {order.customerName}
                </span>
              </div>
              {order.paymentMethod === "platform" && (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Sumber</span>
                    <span className="font-semibold text-slate-900">
                      {order.channelName}
                    </span>
                  </div>
                  {order.externalRef && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">No Ref</span>
                      <span>{order.externalRef}</span>
                    </div>
                  )}
                </>
              )}
              {order.status === "cancelled" && (
                <div className="text-center font-bold text-red-700 border border-red-400 rounded py-0.5 mt-1">
                  *** DIBATALKAN ***
                </div>
              )}
            </div>

            {/* Items */}
            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-2">
              {order.items.map((item) => (
                <div key={item.id}>
                  <div className="font-semibold text-slate-900">
                    {item.menuName}
                  </div>
                  {item.notes && (
                    <div className="text-[11px] text-slate-600 italic">
                      * {item.notes}
                    </div>
                  )}
                  <div className="flex justify-between text-[11px] text-slate-600 tabular-nums">
                    <span>
                      {item.quantity} x {formatRupiah(item.price)}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {formatRupiah(item.subtotal)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-[11px] tabular-nums">
              <div className="flex justify-between text-xs font-bold text-slate-900">
                <span>TOTAL</span>
                <span>{formatRupiah(order.totalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Bayar ({paymentLabel(order)})
                </span>
                <span>{formatRupiah(order.amountPaid)}</span>
              </div>
              {order.paymentMethod === "cash" && (
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Kembali</span>
                  <span>{formatRupiah(order.changeAmount)}</span>
                </div>
              )}
            </div>

            {order.notes && (
              <div className="py-2 border-b border-dashed border-slate-300 text-[11px]">
                <span className="text-slate-600">Catatan: </span>
                <span className="text-slate-900">{order.notes}</span>
              </div>
            )}

            {/* Footer */}
            <div className="pt-3 text-center text-[11px] text-slate-600">
              {settings.receiptFooter || "Terima kasih!"}
            </div>
          </div>
          )}
        </div>

        {/* Action Buttons — minimum 44px touch targets */}
        <div className="shrink-0 p-4 bg-white border-t border-slate-200 space-y-2.5">
          {kitchenEnabled && isNewOrder && printStep === "customer_done" && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-950 flex items-center gap-2">
              <UtensilsCrossed
                className="w-4 h-4 text-amber-700 shrink-0"
                aria-hidden="true"
              />
              <span>
                <strong>Langkah 1 selesai!</strong> Sobek struk pelanggan di
                printer, lalu klik tombol di bawah untuk cetak{" "}
                <strong>Tiket Dapur</strong>.
              </span>
            </div>
          )}

          {kitchenEnabled &&
            isNewOrder &&
            (printStep === "all_done" || printStep === "kitchen_only") && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {printStep === "all_done"
                    ? "Struk pelanggan & Tiket Dapur sudah tercetak."
                    : "Tiket Dapur sudah tercetak."}
                </span>
              </div>
            )}

          <div className="flex flex-wrap gap-2">
            {kitchenEnabled && isNewOrder && printStep === "customer_done" ? (
              <>
                <button
                  type="button"
                  disabled={printing}
                  onClick={handlePrintKitchen}
                  className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold py-2.5 px-4 text-sm transition cursor-pointer whitespace-nowrap"
                >
                  <UtensilsCrossed
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {printing ? "Mencetak..." : "Lanjut Cetak Dapur (2/2)"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={printing}
                  onClick={handlePrintCustomer}
                  title="Cetak ulang struk pelanggan"
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed text-slate-700 font-semibold py-2.5 px-3 text-xs transition cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Struk</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={printing}
                  onClick={handlePrintCustomer}
                  className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-lg font-semibold py-2.5 px-4 text-sm transition cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed ${
                    kitchenEnabled && isNewOrder && printStep === "all_done"
                      ? "border border-slate-300 bg-white hover:bg-slate-100 text-slate-800"
                      : "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white"
                  }`}
                >
                  <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {printing
                      ? "Mencetak..."
                      : kitchenEnabled && isNewOrder && printStep === "idle"
                      ? "Cetak Struk (1/2)"
                      : "Cetak Struk (P)"}
                  </span>
                </button>
                {kitchenEnabled && (
                  <button
                    type="button"
                    disabled={printing}
                    onClick={handlePrintKitchen}
                    title={
                      !isNewOrder ||
                      printStep === "all_done" ||
                      printStep === "kitchen_only"
                        ? "Cetak ulang Tiket Dapur (dengan tanda SALINAN)"
                        : "Cetak Tiket Dapur saja"
                    }
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed text-slate-800 font-semibold py-2.5 px-3.5 text-sm transition cursor-pointer whitespace-nowrap"
                  >
                    <UtensilsCrossed
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Dapur</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={handleClose}
              className={`min-h-[44px] rounded-lg font-semibold py-2.5 px-5 text-sm transition cursor-pointer whitespace-nowrap ${
                kitchenEnabled && isNewOrder && printStep === "all_done"
                  ? "bg-blue-700 hover:bg-blue-800 text-white"
                  : "border border-slate-300 bg-white hover:bg-slate-100 text-slate-900"
              }`}
            >
              {isNewOrder ? "Order Baru" : "Tutup"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
