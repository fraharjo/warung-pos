"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Lock,
  User,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
  ChevronDown,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { isDemoMode } from "@/lib/demo";

const IS_DEMO_MODE = isDemoMode();

const SHOW_DEMO_ACCOUNTS =
  IS_DEMO_MODE ||
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" ||
  process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === "true";

interface LoginFormProps {
  storeName: string;
  storeLogo?: string;
}

export function LoginForm({ storeName, storeLogo }: LoginFormProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    username?: string;
    password?: string;
  }>({});
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const nextErrors: { username?: string; password?: string } = {};
    const trimmedUser = username.trim();
    if (!trimmedUser) {
      nextErrors.username = "Username atau email wajib diisi.";
    } else if (trimmedUser.length < 3 || trimmedUser.length > 120) {
      nextErrors.username = "Username / email harus 3–120 karakter.";
    } else if (trimmedUser.includes("@")) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedUser)) {
        nextErrors.username = "Format email tidak valid.";
      }
    } else if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUser)) {
      nextErrors.username =
        "Username hanya boleh huruf, angka, titik, garis bawah, atau strip.";
    }
    if (!password) {
      nextErrors.password = "Password wajib diisi.";
    } else if (password.length < 4 || password.length > 128) {
      nextErrors.password = "Password harus 4–128 karakter.";
    }
    if (nextErrors.username || nextErrors.password) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmedUser, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Username atau password tidak sesuai");
        setLoading(false);
        return;
      }
      const target =
        data.user.role === "superadmin"
          ? "/superadmin"
          : data.user.role === "admin"
          ? "/admin"
          : "/pos";
      window.location.assign(target);
    } catch {
      setError("Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.");
      setLoading(false);
    }
  }

  function fillDemo(role: "kasir" | "admin") {
    setError("");
    setFieldErrors({});
    if (role === "kasir") {
      setUsername("kasir");
      setPassword("kasir123");
    } else {
      setUsername("admin");
      setPassword("admin123");
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-[#F8FAFC]">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-xl border border-slate-200 p-7 sm:p-8">
          {/* Brand Header */}
          <div className="flex items-center gap-3 pb-6 mb-6 border-b border-slate-200">
            <BrandLogo logoUrl={storeLogo} storeName={storeName} size="md" />
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight leading-tight truncate">
                {storeName}
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Masuk ke sistem Kasir POS &amp; Stok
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

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor="username"
                className="block text-sm font-semibold text-slate-800 mb-1.5"
              >
                Username atau Email
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  maxLength={120}
                  aria-invalid={Boolean(fieldErrors.username)}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value.replace(/\s/g, ""));
                    if (fieldErrors.username) {
                      setFieldErrors((prev) => ({ ...prev, username: undefined }));
                    }
                  }}
                  placeholder="Masukkan username atau email"
                  className={`w-full rounded-lg border bg-white pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-500 transition ${
                    fieldErrors.username
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
              </div>
              {fieldErrors.username && (
                <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                  {fieldErrors.username}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="password"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                >
                  Lupa password?
                </Link>
              </div>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  maxLength={128}
                  aria-invalid={Boolean(fieldErrors.password)}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  placeholder="Masukkan password"
                  className={`w-full rounded-lg border bg-white pl-10 pr-12 py-3 text-sm text-slate-900 placeholder:text-slate-500 transition ${
                    fieldErrors.password
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-md flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className={`w-full mt-2 min-h-[46px] flex items-center justify-center gap-2 rounded-lg font-semibold py-3 px-4 text-sm transition ${
                loading
                  ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                  : "bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white cursor-pointer"
              }`}
            >
              {loading ? (
                <span>Memproses...</span>
              ) : (
                <>
                  <span>Masuk</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-200 text-center text-xs text-slate-600">
            Belum punya akun warung?{" "}
            <Link
              href="/register"
              className="font-bold text-blue-700 hover:text-blue-800 hover:underline"
            >
              Daftar Warung Baru
            </Link>
          </div>

          {SHOW_DEMO_ACCOUNTS && (
            <details
              open={IS_DEMO_MODE}
              className="mt-6 pt-5 border-t border-slate-200 group"
            >
              <summary className="list-none flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer select-none">
                <span>
                  {IS_DEMO_MODE
                    ? "Akun Demo (klik untuk isi otomatis)"
                    : "Akses akun demo lokal"}
                </span>
                <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180" />
              </summary>
              <div className="grid grid-cols-2 gap-2.5 mt-3">
                <button
                  type="button"
                  onClick={() => fillDemo("kasir")}
                  className="rounded-lg border border-slate-200 hover:border-blue-700 hover:bg-blue-50 px-3 py-2.5 text-left transition cursor-pointer"
                >
                  <div className="text-xs font-bold text-slate-900">Kasir</div>
                  <div className="text-xs font-mono text-slate-600 mt-0.5">
                    kasir / kasir123
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo("admin")}
                  className="rounded-lg border border-slate-200 hover:border-blue-700 hover:bg-blue-50 px-3 py-2.5 text-left transition cursor-pointer"
                >
                  <div className="text-xs font-bold text-slate-900">Admin</div>
                  <div className="text-xs font-mono text-slate-600 mt-0.5">
                    admin / admin123
                  </div>
                </button>
              </div>
              {IS_DEMO_MODE && (
                <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                  Mode Demo Publik aktif — akun demo &amp; pengaturan toko
                  dilindungi, dan data di-reset otomatis setiap hari pukul 03:00
                  WIB.
                </p>
              )}
            </details>
          )}
        </div>
      </div>
    </main>
  );
}
