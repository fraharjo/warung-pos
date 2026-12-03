"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { formatRupiah, formatTimeWIB } from "@/lib/format";
import { CASH_IN_REASONS, CASH_OUT_REASONS } from "@/lib/shifts";
import type { CashMovementType, Shift } from "@/lib/types";

interface CashMovementModalProps {
  open: boolean;
  shift: Shift;
  onClose: () => void;
  onSaved: (updatedShift: Shift, message: string) => void;
  onError: (msg: string) => void;
}

export function CashMovementModal({
  open,
  shift,
  onClose,
  onSaved,
  onError,
}: CashMovementModalProps) {
  const [type, setType] = useState<CashMovementType>("out");
  const [amountInput, setAmountInput] = useState("");
  const [reason, setReason] = useState<string>(CASH_OUT_REASONS[0]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setType("out");
      setAmountInput("");
      setReason(CASH_OUT_REASONS[0]);
      setNote("");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const reasons = type === "out" ? CASH_OUT_REASONS : CASH_IN_REASONS;
  const parsedAmount = Number(amountInput.replace(/[^0-9]/g, "")) || 0;
  const previewExpected =
    shift.summary.expectedCash + (type === "in" ? parsedAmount : -parsedAmount);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (parsedAmount <= 0) {
      onError("Masukkan nominal lebih dari Rp 0");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/shifts/${shift.id}/cash`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          amount: parsedAmount,
          reason,
          note: note.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || "Gagal mencatat kas");
        return;
      }
      onSaved(
        data.shift,
        `${type === "out" ? "Kas keluar" : "Kas masuk"} ${formatRupiah(
          parsedAmount
        )} dicatat`
      );
      onClose();
    } catch {
      onError("Koneksi gagal saat mencatat kas");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-movement-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <h2
              id="cash-movement-title"
              className="text-base font-bold text-slate-900"
            >
              {type === "out" ? "Kas keluar" : "Kas masuk"}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Shift {shift.cashierName} · sejak {formatTimeWIB(shift.openedAt)}{" "}
              WIB
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup modal kas"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setType("out");
                setReason(CASH_OUT_REASONS[0]);
              }}
              className={`min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer ${
                type === "out"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Kas keluar
            </button>
            <button
              type="button"
              onClick={() => {
                setType("in");
                setReason(CASH_IN_REASONS[0]);
              }}
              className={`min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer ${
                type === "in"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Kas masuk
            </button>
          </div>

          <div>
            <label
              htmlFor="cash-movement-amount"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2"
            >
              Nominal
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="text-base font-bold text-slate-500 absolute left-4 top-1/2 -translate-y-1/2"
              >
                Rp
              </span>
              <input
                id="cash-movement-amount"
                type="text"
                inputMode="numeric"
                autoFocus
                required
                value={amountInput}
                onChange={(e) => {
                  const digits = e.target.value
                    .replace(/[^0-9]/g, "")
                    .replace(/^0+/, "")
                    .slice(0, 10);
                  setAmountInput(
                    digits ? Number(digits).toLocaleString("id-ID") : ""
                  );
                }}
                placeholder="15.000"
                className="w-full min-h-[50px] rounded-xl border-2 border-blue-700 pl-12 pr-4 py-2 text-xl font-extrabold font-mono text-slate-900 tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Alasan
            </span>
            <div className="flex flex-wrap gap-2">
              {reasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer ${
                    reason === r
                      ? "bg-blue-50 border-blue-700 text-blue-700"
                      : "bg-white border-slate-300 text-slate-700 hover:border-slate-500"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="cash-movement-note"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2"
            >
              Catatan
            </label>
            <input
              id="cash-movement-note"
              type="text"
              maxLength={100}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                type === "out"
                  ? "Contoh: Es batu 2 plastik"
                  : "Contoh: Tambah uang receh"
              }
              className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
            />
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">
              Kas di laci seharusnya
            </span>
            <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
              {formatRupiah(previewExpected)}
            </span>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5">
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
            disabled={submitting || parsedAmount <= 0}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-bold cursor-pointer"
          >
            {submitting
              ? "Menyimpan..."
              : type === "out"
              ? "Catat kas keluar"
              : "Catat kas masuk"}
          </button>
        </div>
      </form>
    </div>
  );
}
