import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PwaRegister } from "@/components/PwaRegister";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  let storeName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS";
  try {
    const session = await getSession();
    if (session) {
      const settings = await getDb().getSettings(session.storeId);
      if (settings.storeName?.trim()) {
        storeName = settings.storeName;
      }
    }
  } catch {
    // Fallback during static analysis / unavailable DB
  }

  return {
    title: `${storeName} — Kasir POS & Stok`,
    description:
      "Aplikasi kasir POS untuk mencatat pesanan, hitung kembalian, cetak struk termal 58mm/80mm, dan melacak stok menu.",
    manifest: "/manifest.json",
  };
}

export const viewport: Viewport = {
  themeColor: "#1D4ED8",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isVercelProduction = process.env.VERCEL_ENV === "production";

  return (
    <html lang="id">
      <body className="min-h-screen bg-[#F8FAFC] text-slate-900 antialiased">
        <PwaRegister />
        {children}
        {isVercelProduction && <Analytics />}
      </body>
    </html>
  );
}
