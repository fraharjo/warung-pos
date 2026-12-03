"use client";

import { useEffect, useRef } from "react";
import { X, QrCode, Banknote, Printer } from "lucide-react";
import { formatRupiah } from "@/lib/format";
import type { Menu, PaymentMethod } from "@/lib/types";

interface PaymentModalProps {
  open: boolean;
  totalItems: number;
  totalAmount: number;
  diningLabel: string;
  paymentMethod: PaymentMethod;
  onChangePaymentMethod: (method: "cash" | "qris") => void;
  cashInput: string;
  onChangeCashInput: (val: string) => void;
  parsedCash: number;
  changeAmount: number;
  quickCashOptions: number[];
  cartEntries: Array<{ menu: Menu; quantity: number; unitPrice: number }>;
  qrisImage: string;
  submitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function PaymentModal({
  open,
  totalItems,
  totalAmount,
  diningLabel,
  paymentMethod,
  onChangePaymentMethod,
  cashInput,
  onChangeCashInput,
  parsedCash,
  changeAmount,
  quickCashOptions,
  cartEntries,
  qrisImage,
  submitting,
  onClose,
  onConfirm,
}: PaymentModalProps) {
  const cashInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  useEffect(() => {
    if (open && paymentMethod === "cash") {
      setTimeout(() => cashInputRef.current?.focus(), 60);
    }
  }, [open, paymentMethod]);

  if (!open) return null;

  const isCash = paymentMethod === "cash";
  const canSubmit = !submitting && (!isCash || parsedCash >= totalAmount);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <h2
            id="payment-modal-title"
            className="text-lg font-bold text-slate-900"
          >
            Pembayaran
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup modal pembayaran"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {/* Dark Hero Total Banner */}
          <div className="rounded-xl bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-xs text-slate-300 leading-relaxed">
              <div className="font-semibold text-slate-100">
                Total order · {totalItems} item
              </div>
              <div>{diningLabel} · Langsung</div>
            </div>
            <div className="text-2xl font-extrabold font-mono tabular-nums tracking-tight">
              {formatRupiah(totalAmount)}
            </div>
          </div>

          {/* Payment Method Toggle */}
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Metode Bayar
            </div>
            <div
              className="grid grid-cols-2 gap-2.5"
              role="group"
              aria-label="Metode bayar"
            >
              <button
                type="button"
                aria-pressed={isCash}
                onClick={() => onChangePaymentMethod("cash")}
                className={`min-h-[46px] flex items-center justify-center gap-2 rounded-xl border text-sm font-bold transition cursor-pointer ${
                  isCash
                    ? "bg-blue-50 border-blue-700 text-blue-700"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Banknote className="w-4 h-4" aria-hidden="true" />
                <span>Tunai</span>
              </button>
              <button
                type="button"
                aria-pressed={!isCash}
                onClick={() => onChangePaymentMethod("qris")}
                className={`min-h-[46px] flex items-center justify-center gap-2 rounded-xl border text-sm font-bold transition cursor-pointer ${
                  !isCash
                    ? "bg-blue-50 border-blue-700 text-blue-700"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <QrCode className="w-4 h-4" aria-hidden="true" />
                <span>QRIS</span>
              </button>
            </div>
          </div>

          {isCash ? (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="modal-cash-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2"
                >
                  Uang Diterima
                </label>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="text-base font-bold text-slate-500 absolute left-4 top-1/2 -translate-y-1/2"
                  >
                    Rp
                  </span>
                  <input
                    ref={cashInputRef}
                    id="modal-cash-input"
                    type="text"
                    inputMode="numeric"
                    value={cashInput}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/[^0-9]/g, "");
                      onChangeCashInput(
                        digits ? Number(digits).toLocaleString("id-ID") : ""
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canSubmit) {
                        e.preventDefault();
                        onConfirm();
                      }
                    }}
                    placeholder="0"
                    className="w-full min-h-[52px] rounded-xl border-2 border-blue-700 pl-12 pr-4 py-2.5 text-xl font-extrabold font-mono text-slate-900 placeholder:text-slate-300 tabular-nums focus:outline-none"
                  />
                </div>
              </div>

              {/* Quick Cash Buttons */}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangeCashInput(totalAmount.toLocaleString("id-ID"))
                  }
                  className={`min-h-[42px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                    parsedCash === totalAmount
                      ? "bg-blue-50 border-blue-700 text-blue-700"
                      : "bg-white border-slate-300 text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  Pas
                </button>
                {quickCashOptions.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() =>
                      onChangeCashInput(val.toLocaleString("id-ID"))
                    }
                    className={`min-h-[42px] rounded-xl border text-xs font-bold font-mono tabular-nums transition cursor-pointer ${
                      parsedCash === val
                        ? "bg-blue-50 border-blue-700 text-blue-700"
                        : "bg-white border-slate-300 text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    {val / 1000}rb
                  </button>
                ))}
              </div>

              {/* Live Change Banner */}
              {parsedCash > 0 && (
                <div
                  className={`rounded-xl border px-4 py-3 flex items-center justify-between ${
                    changeAmount >= 0
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-red-50 border-red-200 text-red-800"
                  }`}
                >
                  <span className="text-sm font-bold">
                    {changeAmount >= 0 ? "Kembalian" : "Uang Kurang"}
                  </span>
                  <span className="text-xl font-extrabold font-mono tabular-nums">
                    {formatRupiah(Math.abs(changeAmount))}
                  </span>
                </div>
              )}

              {/* Compact Order Summary */}
              <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
                {cartEntries.map(({ menu, quantity, unitPrice }) => (
                  <div
                    key={menu.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      {quantity}× {menu.name}
                    </span>
                    <span className="font-mono tabular-nums text-slate-800 shrink-0">
                      {formatRupiah(unitPrice * quantity)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 text-center space-y-3">
              {qrisImage ? (
                <>
                  <div className="inline-block rounded-2xl bg-white p-3 border border-slate-200 shadow-sm">
                    <img
                      src={qrisImage}
                      alt="QRIS Toko"
                      className="w-52 h-52 object-contain mx-auto"
                    />
                  </div>
                  <p className="text-xs font-medium text-slate-700">
                    Minta pelanggan scan dengan e-wallet atau m-banking sebesar{" "}
                    <strong className="font-mono text-slate-900">
                      {formatRupiah(totalAmount)}
                    </strong>
                  </p>
                  <div className="inline-flex items-center px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold">
                    Pastikan notifikasi pembayaran masuk sebelum selesaikan
                  </div>
                </>
              ) : (
                <div className="py-4 space-y-2.5">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-blue-700">
                    <QrCode className="w-7 h-7" aria-hidden="true" />
                  </div>
                  <div className="text-sm font-bold text-slate-900">
                    Pembayaran QRIS · {formatRupiah(totalAmount)}
                  </div>
                  <p className="text-xs text-slate-600 max-w-xs mx-auto leading-relaxed">
                    Pastikan pembayaran QRIS sudah masuk ke rekening warung, lalu
                    klik <strong>Selesai &amp; cetak struk</strong>.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Tips: Admin dapat mengupload gambar QRIS statis di menu{" "}
                    <strong>Pengaturan → General</strong>.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-sm font-semibold text-slate-800 cursor-pointer"
          >
            Kembali
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={onConfirm}
            className={`flex-1 min-h-[46px] px-4 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition ${
              canSubmit
                ? "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white cursor-pointer"
                : "bg-slate-200 text-slate-500 cursor-not-allowed"
            }`}
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>
              {submitting
                ? "Menyimpan..."
                : isCash && parsedCash < totalAmount
                ? `Kurang ${formatRupiah(totalAmount - parsedCash)}`
                : "Selesai & cetak struk"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
