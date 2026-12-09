"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Mail,
  ArrowLeft,
  Send,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";

export function ForgotPasswordForm({ appName }: { appName: string }) {
  const [identifier, setIdentifier] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  function formatCountdown(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    const trimmed = identifier.trim();
    if (!trimmed || trimmed.length < 3) {
      setError("Masukkan email atau username yang terdaftar.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal memproses permintaan reset password");
        return;
      }
      setSuccess(
        data.message ||
          "Jika akun & email terdaftar, link reset password sudah dikirim."
      );
      setIdentifier("");
      setCooldownSec(120);
    } catch {
      setError("Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-[#F8FAFC]">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-xl border border-slate-200 p-7 sm:p-8">
          <div className="flex items-center gap-3 pb-5 mb-5 border-b border-slate-200">
            <BrandLogo storeName={appName} size="md" />
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight leading-tight">
                Lupa Password
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Link reset akan dikirim ke email akun Anda
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg bg-red-50 border border-red-200 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-700"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-sm text-emerald-900"
            >
              <CheckCircle2
                className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700"
                aria-hidden="true"
              />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor="forgot-identifier"
                className="block text-sm font-semibold text-slate-800 mb-1.5"
              >
                Email atau Username
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="forgot-identifier"
                  type="text"
                  maxLength={120}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="nama@email.com atau username"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 transition"
                />
              </div>
              <p className="text-xs text-slate-500 mt-1.5">
                Pastikan akun Anda sudah memiliki alamat email yang tersimpan di
                Pengaturan → Pengguna.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || cooldownSec > 0}
              className={`w-full min-h-[46px] flex items-center justify-center gap-2 rounded-lg font-semibold py-3 px-4 text-sm transition ${
                loading || cooldownSec > 0
                  ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                  : "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white cursor-pointer"
              }`}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>
                {loading
                  ? "Mengirim..."
                  : cooldownSec > 0
                  ? `Tunggu ${formatCountdown(cooldownSec)} untuk kirim ulang`
                  : "Kirim Link Reset"}
              </span>
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-200 text-center">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Kembali ke halaman Login</span>
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
