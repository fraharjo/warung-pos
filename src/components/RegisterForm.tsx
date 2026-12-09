"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Store,
  User,
  Mail,
  AtSign,
  Lock,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldErrors {
  storeName?: string;
  ownerName?: string;
  email?: string;
  username?: string;
  password?: string;
  confirmPassword?: string;
}

export function RegisterForm() {
  const [storeName, setStoreName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [seedSampleMenus, setSeedSampleMenus] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);

  function clearField(field: keyof FieldErrors) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const next: FieldErrors = {};
    const sName = storeName.trim();
    const oName = ownerName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanUser = username.trim();

    if (!sName || sName.length < 2 || sName.length > 80) {
      next.storeName = "Nama warung/usaha harus 2–80 karakter.";
    }
    if (!oName || oName.length < 2 || oName.length > 80) {
      next.ownerName = "Nama pemilik harus 2–80 karakter.";
    }
    if (!cleanEmail || cleanEmail.length > 120 || !EMAIL_RE.test(cleanEmail)) {
      next.email = "Masukkan alamat email yang valid.";
    }
    if (!cleanUser || cleanUser.length < 3 || cleanUser.length > 40) {
      next.username = "Username harus 3–40 karakter.";
    } else if (!/^[a-zA-Z0-9._-]+$/.test(cleanUser)) {
      next.username =
        "Username hanya boleh huruf, angka, titik, garis bawah, atau strip.";
    }
    if (!password || password.length < 4 || password.length > 128) {
      next.password = "Password harus 4–128 karakter.";
    }
    if (confirmPassword !== password) {
      next.confirmPassword = "Konfirmasi password tidak cocok.";
    }

    if (Object.keys(next).length > 0) {
      setFieldErrors(next);
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeName: sName,
          ownerName: oName,
          email: cleanEmail,
          username: cleanUser,
          password,
          seedSampleMenus,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal mendaftarkan warung");
        setLoading(false);
        return;
      }
      window.location.assign("/admin");
    } catch {
      setError("Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 py-8 bg-[#F8FAFC]">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-xl border border-slate-200 p-7 sm:p-8">
          {/* Header */}
          <div className="flex items-center gap-3 pb-5 mb-5 border-b border-slate-200">
            <BrandLogo storeName="Warung POS" size="md" />
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight leading-tight">
                Daftar Warung Baru
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                Buat ruang kasir &amp; admin khusus untuk usaha Anda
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

          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <div>
              <label
                htmlFor="reg-store-name"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                Nama Warung / Usaha
              </label>
              <div className="relative">
                <Store
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="reg-store-name"
                  type="text"
                  maxLength={80}
                  value={storeName}
                  onChange={(e) => {
                    setStoreName(e.target.value);
                    clearField("storeName");
                  }}
                  placeholder="Contoh: Warung Ayam Bakar Bu Sari"
                  className={`w-full rounded-lg border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition ${
                    fieldErrors.storeName
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
              </div>
              {fieldErrors.storeName && (
                <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                  {fieldErrors.storeName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="reg-owner-name"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                Nama Pemilik
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="reg-owner-name"
                  type="text"
                  maxLength={80}
                  value={ownerName}
                  onChange={(e) => {
                    setOwnerName(e.target.value);
                    clearField("ownerName");
                  }}
                  placeholder="Contoh: Ibu Sari"
                  className={`w-full rounded-lg border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition ${
                    fieldErrors.ownerName
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
              </div>
              {fieldErrors.ownerName && (
                <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                  {fieldErrors.ownerName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="reg-email"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                Email
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  maxLength={120}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearField("email");
                  }}
                  placeholder="nama@email.com"
                  className={`w-full rounded-lg border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition ${
                    fieldErrors.email
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
              </div>
              {fieldErrors.email && (
                <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="reg-username"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                Username Admin
              </label>
              <div className="relative">
                <AtSign
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="reg-username"
                  type="text"
                  autoComplete="username"
                  maxLength={40}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ""));
                    clearField("username");
                  }}
                  placeholder="contoh: busari"
                  className={`w-full rounded-lg border bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition ${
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    maxLength={128}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearField("password");
                    }}
                    placeholder="Min. 4 karakter"
                    className={`w-full rounded-lg border bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition ${
                      fieldErrors.password
                        ? "border-red-600 focus:border-red-600"
                        : "border-slate-300 focus:border-blue-700"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "Sembunyikan password" : "Lihat password"
                    }
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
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

              <div>
                <label
                  htmlFor="reg-confirm"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Konfirmasi Password
                </label>
                <input
                  id="reg-confirm"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    clearField("confirmPassword");
                  }}
                  placeholder="Ulangi password"
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition ${
                    fieldErrors.confirmPassword
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
                {fieldErrors.confirmPassword && (
                  <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 cursor-pointer hover:border-slate-300 transition">
              <input
                type="checkbox"
                checked={seedSampleMenus}
                onChange={(e) => setSeedSampleMenus(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer shrink-0"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                <strong className="text-slate-900">Isi menu contoh dulu</strong>{" "}
                — tambahkan beberapa menu contoh supaya bisa langsung coba
                kasir. Jika tidak dicentang, warung mulai bersih dengan kategori
                dasar (Makanan, Minuman, Lainnya).
              </span>
            </label>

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
                <span>Membuat warung...</span>
              ) : (
                <>
                  <span>Buat Warung &amp; Masuk</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-200 text-center text-xs text-slate-600">
            Sudah punya akun warung?{" "}
            <Link
              href="/login"
              className="font-bold text-blue-700 hover:text-blue-800 hover:underline"
            >
              Masuk di sini
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
