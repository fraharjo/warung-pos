"use client";

import { Info } from "lucide-react";
import { isDemoMode } from "@/lib/demo";

export function DemoBanner({ storeId }: { storeId?: number }) {
  if (!isDemoMode(storeId)) return null;

  return (
    <div className="print:hidden w-full bg-amber-50 border-b border-amber-200 text-amber-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-2 text-xs sm:text-sm">
        <Info className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
        <p className="leading-snug">
          <span className="font-semibold">Mode Demo Publik:</span> Bebas coba
          transaksi, stok, &amp; menu. Akun demo dan pengaturan toko dilindungi,
          dan data di-reset otomatis setiap hari pukul 03:00 WIB.
        </p>
      </div>
    </div>
  );
}
