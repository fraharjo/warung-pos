"use client";

import { useState } from "react";
import Link from "next/link";
import { LayoutDashboard, LogOut } from "lucide-react";
import { formatDateTimeWIB, formatRupiah } from "@/lib/format";
import type { SessionUser, Shift } from "@/lib/types";

interface OpenShiftModalProps {
  user: SessionUser;
  storeName: string;
  suggestedOpeningCash: number | null;
  onOpened: (shift: Shift) => void;
  onLogout: () => void;
  onError: (msg: string) => void;
}

export function OpenShiftModal({
  user,
  storeName,
  suggestedOpeningCash,
  onOpened,
  onLogout,
  onError,
}: OpenShiftModalProps) {
  const defaultVal =
    suggestedOpeningCash !== null && suggestedOpeningCash > 0
      ? suggestedOpeningCash
      : 200_000;
  const [cashInput, setCashInput] = useState(
    defaultVal.toLocaleString("id-ID")
  );
  const [submitting, setSubmitting] = useState(false);

  const parsedCash = Number(cashInput.replace(/[^0-9]/g, "")) || 0;
  const presets = [100_000, 200_000, 300_000].filter(
    (v) => v !== suggestedOpeningCash
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openingCash: parsedCash }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || "Gagal membuka kasir");
        return;
      }
      onOpened(data.shift);
    } catch {
      onError("Koneksi gagal saat membuka kasir");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-bold text-slate-900 text-base truncate">
            {storeName}
          </div>
          <div className="text-xs text-slate-600 truncate">
            Kasir: <strong className="text-slate-800">{user.name}</strong>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {(user.role === "admin" || user.role === "superadmin") && (
            <Link
              href="/admin"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Admin</span>
            </Link>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
        >
          <div className="px-6 py-5 border-b border-slate-200">
            <h1 className="text-lg font-bold text-slate-900">Buka kasir</h1>
            <p className="text-xs text-slate-600 mt-0.5">
              {user.name} · {formatDateTimeWIB(new Date().toISOString())} WIB
            </p>
          </div>

          <div className="p-6 space-y-4">
            <div>
              <label
                htmlFor="open-shift-cash"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2"
              >
                Modal Awal (Uang di Laci)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="text-base font-bold text-slate-500 absolute left-4 top-1/2 -translate-y-1/2"
                >
                  Rp
                </span>
                <input
                  id="open-shift-cash"
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  value={cashInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 10);
                    const cleaned = digits.replace(/^0+(?=\d)/, "");
                    setCashInput(
                      cleaned ? Number(cleaned).toLocaleString("id-ID") : ""
                    );
                  }}
                  placeholder="0"
                  className="w-full min-h-[52px] rounded-xl border-2 border-blue-700 pl-12 pr-4 py-2.5 text-xl font-extrabold font-mono text-slate-900 tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {suggestedOpeningCash !== null && suggestedOpeningCash > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setCashInput(suggestedOpeningCash.toLocaleString("id-ID"))
                  }
                  className={`min-h-[36px] px-3 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer ${
                    parsedCash === suggestedOpeningCash
                      ? "bg-blue-50 border-blue-700 text-blue-700"
                      : "bg-white border-slate-300 text-slate-700 hover:border-slate-500"
                  }`}
                >
                  Sama seperti kemarin ·{" "}
                  {suggestedOpeningCash >= 1000
                    ? `${Math.round(suggestedOpeningCash / 1000)}rb`
                    : formatRupiah(suggestedOpeningCash)}
                </button>
              )}
              {presets.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setCashInput(val.toLocaleString("id-ID"))}
                  className={`min-h-[36px] px-3 py-1.5 rounded-full border text-xs font-semibold font-mono tabular-nums transition cursor-pointer ${
                    parsedCash === val
                      ? "bg-blue-50 border-blue-700 text-blue-700"
                      : "bg-white border-slate-300 text-slate-700 hover:border-slate-500"
                  }`}
                >
                  {val / 1000}rb
                </button>
              ))}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-3 text-xs text-slate-600 leading-relaxed">
              Hitung uang fisik di laci dulu, lalu isi sesuai jumlahnya. Angka
              ini jadi dasar hitungan kas saat tutup kasir.
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 active:bg-blue-900 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-bold transition cursor-pointer"
            >
              {submitting ? "Membuka shift..." : "Mulai shift"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
