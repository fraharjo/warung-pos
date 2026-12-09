"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";

export function ResetPasswordForm({
  appName,
  token,
  tokenStatus = "valid",
}: {
  appName: string;
  token: string;
  tokenStatus?: "valid" | "used" | "expired" | "invalid";
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!token) {
      setError("Link reset password tidak valid. Minta link baru di halaman Lupa Password.");
      return;
    }
    if (!password || password.length < 4 || password.length > 128) {
      setError("Password baru harus 4–128 karakter.");
      return;
    }
    if (password !== confirm) {
      setError("Konfirmasi password tidak cocok.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal memperbarui password");
        return;
      }
      setDone(true);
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
                Buat Password Baru
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Masukkan password baru untuk akun Anda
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

          {tokenStatus !== "valid" ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-3 text-sm text-amber-950"
              >
                <AlertCircle
                  className="w-4 h-4 shrink-0 mt-0.5 text-amber-700"
                  aria-hidden="true"
                />
                <span>
                  {tokenStatus === "used"
                    ? "Link reset password ini sudah pernah digunakan. Silakan login dengan password baru Anda atau minta link baru."
                    : tokenStatus === "expired"
                    ? "Link reset password ini sudah kadaluarsa (berlaku 15 menit). Silakan minta link baru."
                    : "Link reset password tidak valid. Pastikan Anda membuka link lengkap dari email."}
                </span>
              </div>
              <Link
                href="/forgot-password"
                className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold py-3 px-4 text-sm transition"
              >
                <span>Minta Link Reset Baru</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          ) : done ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-sm text-emerald-900">
                <CheckCircle2
                  className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700"
                  aria-hidden="true"
                />
                <span>
                  Password berhasil diperbarui! Silakan masuk dengan password baru
                  Anda.
                </span>
              </div>
              <Link
                href="/login"
                className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold py-3 px-4 text-sm transition"
              >
                <span>Masuk Sekarang</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="reset-password"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Password Baru
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="reset-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 4 karakter"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-12 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "Sembunyikan password" : "Lihat password"
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-md flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Konfirmasi Password Baru
                </label>
                <input
                  id="reset-confirm"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  maxLength={128}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 transition"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className={`w-full min-h-[46px] flex items-center justify-center gap-2 rounded-lg font-semibold py-3 px-4 text-sm transition ${
                  loading
                    ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                    : "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white cursor-pointer"
                }`}
              >
                <span>{loading ? "Menyimpan..." : "Simpan Password Baru"}</span>
              </button>
            </form>
          )}

          {!done && (
            <div className="mt-5 pt-4 border-t border-slate-200 text-center">
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kembali ke Login</span>
              </Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
