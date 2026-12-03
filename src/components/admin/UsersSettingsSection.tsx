"use client";

import { useRef, useState } from "react";
import {
  UserPlus,
  Trash2,
  KeyRound,
  Store,
  Save,
  ChevronDown,
  Upload,
  X,
  QrCode,
} from "lucide-react";
import { resizeImageFileToDataUrl } from "@/lib/image-client";
import type {
  PlatformConfig,
  StoreSettings,
  User,
  UserRole,
} from "@/lib/types";
import { ConfirmModal } from "../ConfirmModal";
import { BrandLogo } from "../BrandLogo";

async function resizeImageToDataUrl(file: File): Promise<string> {
  if (file.type === "image/svg+xml") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Gagal membaca file SVG"));
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 192;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Browser tidak mendukung pemrosesan gambar"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/png"));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("File gambar tidak valid"));
    };
    img.src = objectUrl;
  });
}

interface UsersSettingsSectionProps {
  currentUserId: number;
  initialUsers: User[];
  initialSettings: StoreSettings;
  dbMode: "postgres" | "local";
  onSettingsUpdated: (settings: StoreSettings) => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

export function UsersSettingsSection({
  currentUserId,
  initialUsers,
  initialSettings,
  dbMode,
  onSettingsUpdated,
  onNotify,
}: UsersSettingsSectionProps) {
  const [users, setUsers] = useState<User[]>(initialUsers);
  const [settings, setSettings] = useState<StoreSettings>(initialSettings);

  // Add user form (collapsible for progressive disclosure, matching MenusSection)
  const [showAddUser, setShowAddUser] = useState(false);
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("kasir");
  const [addingUser, setAddingUser] = useState(false);

  // Reset password inline
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState("");

  // Accessible Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Settings saving
  const [savingSettings, setSavingSettings] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const qrisInputRef = useRef<HTMLInputElement | null>(null);

  async function handleQrisFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onNotify("error", "Pilih file gambar QRIS (PNG, JPG, atau WebP)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify("error", "Ukuran file gambar maksimal 5MB");
      return;
    }
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, {
        maxDim: 640,
        mimeType: "image/jpeg",
        quality: 0.85,
      });
      setSettings((prev) => ({ ...prev, qrisImage: dataUrl }));
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Gagal memproses gambar QRIS"
      );
    }
  }

  // Quick notes manager
  const [newQuickNote, setNewQuickNote] = useState("");
  const [savingQuickNotes, setSavingQuickNotes] = useState(false);

  // Blind shift close toggle
  const [savingShiftMode, setSavingShiftMode] = useState(false);

  async function toggleBlindShiftClose() {
    const nextVal = !settings.blindShiftClose;
    setSavingShiftMode(true);
    try {
      const res = await fetch("/api/settings/shift-mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blindShiftClose: nextVal }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal mengubah mode tutup kasir");
        return;
      }
      const updated = { ...settings, blindShiftClose: data.blindShiftClose };
      setSettings(updated);
      onSettingsUpdated(updated);
      onNotify(
        "success",
        nextVal ? "Mode Hitung Buta diaktifkan" : "Mode Hitung Buta dimatikan"
      );
    } catch {
      onNotify("error", "Koneksi gagal saat mengubah mode tutup kasir");
    } finally {
      setSavingShiftMode(false);
    }
  }

  // Ojol platform manager (string-backed inputs to avoid leading-zero bugs like "025")
  interface PlatformDraftRow {
    slug: string;
    name: string;
    markupInput: string;
    commissionInput: string;
  }
  interface PlatformRowErrors {
    name?: string;
    markup?: string;
    commission?: string;
  }

  function sanitizePercentInput(raw: string): string {
    const cleaned = raw.replace(",", ".").replace(/[^0-9.]/g, "");
    const parts = cleaned.split(".");
    let intPart = parts[0] ?? "";
    // Strip leading zeros (e.g., "025" -> "25"), keep single "0"
    if (intPart.length > 1) {
      intPart = intPart.replace(/^0+/, "") || "0";
    }
    if (intPart.length > 3) {
      intPart = intPart.slice(0, 3);
    }
    if (parts.length > 1) {
      const decPart = parts[1].slice(0, 2);
      return `${intPart || "0"}.${decPart}`;
    }
    return intPart;
  }

  function toDraftRows(list: PlatformConfig[]): PlatformDraftRow[] {
    return list.map((p) => ({
      slug: p.slug,
      name: p.name,
      markupInput: String(p.markupPct ?? 0),
      commissionInput: String(p.commissionPct ?? 0),
    }));
  }

  const [platformDraft, setPlatformDraft] = useState<PlatformDraftRow[]>(() =>
    toDraftRows(initialSettings.platforms ?? [])
  );
  const [platformErrors, setPlatformErrors] = useState<
    Record<number, PlatformRowErrors>
  >({});
  const [savingPlatforms, setSavingPlatforms] = useState(false);

  function validatePlatformRows(
    rows: PlatformDraftRow[]
  ): {
    errors: Record<number, PlatformRowErrors>;
    payload: PlatformConfig[];
  } {
    const errors: Record<number, PlatformRowErrors> = {};
    const payload: PlatformConfig[] = [];
    const seenNames = new Map<string, number>();

    rows.forEach((row, idx) => {
      const rowErr: PlatformRowErrors = {};
      const trimmedName = row.name.trim();
      if (!trimmedName) {
        rowErr.name = "Nama platform wajib diisi.";
      } else if (trimmedName.length < 2) {
        rowErr.name = "Nama platform minimal 2 karakter.";
      } else if (trimmedName.length > 24) {
        rowErr.name = "Nama platform maksimal 24 karakter.";
      } else if (!/[a-zA-Z0-9]/.test(trimmedName)) {
        rowErr.name = "Nama platform harus mengandung huruf atau angka.";
      } else {
        const lower = trimmedName.toLowerCase();
        if (seenNames.has(lower)) {
          rowErr.name = `Nama platform "${trimmedName}" duplikat.`;
        } else {
          seenNames.set(lower, idx);
        }
      }

      const markupVal =
        row.markupInput.trim() === "" ? 0 : Number(row.markupInput);
      if (Number.isNaN(markupVal) || !Number.isFinite(markupVal)) {
        rowErr.markup = "Markup harus berupa angka yang valid.";
      } else if (markupVal < 0 || markupVal > 200) {
        rowErr.markup = "Markup harus antara 0% sampai 200%.";
      }

      const commVal =
        row.commissionInput.trim() === "" ? 0 : Number(row.commissionInput);
      if (Number.isNaN(commVal) || !Number.isFinite(commVal)) {
        rowErr.commission = "Komisi harus berupa angka yang valid.";
      } else if (commVal < 0 || commVal > 100) {
        rowErr.commission = "Komisi harus antara 0% sampai 100%.";
      }

      if (rowErr.name || rowErr.markup || rowErr.commission) {
        errors[idx] = rowErr;
      } else {
        payload.push({
          slug: row.slug,
          name: trimmedName,
          markupPct: Math.round(markupVal * 100) / 100,
          commissionPct: Math.round(commVal * 100) / 100,
        });
      }
    });

    return { errors, payload };
  }

  async function savePlatforms() {
    const { errors, payload } = validatePlatformRows(platformDraft);
    if (Object.keys(errors).length > 0) {
      setPlatformErrors(errors);
      onNotify("error", "Periksa kembali isian platform ojol yang bertanda merah");
      return;
    }

    setPlatformErrors({});
    setSavingPlatforms(true);
    try {
      const res = await fetch("/api/settings/platforms", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platforms: payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan platform ojol");
        return;
      }
      setPlatformDraft(toDraftRows(data.platforms));
      const updated = { ...settings, platforms: data.platforms };
      setSettings(updated);
      onSettingsUpdated(updated);
      onNotify("success", "Pengaturan platform ojol disimpan");
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan platform ojol");
    } finally {
      setSavingPlatforms(false);
    }
  }

  async function persistQuickNotes(nextNotes: string[]) {
    setSavingQuickNotes(true);
    try {
      const res = await fetch("/api/settings/quick-notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickNotes: nextNotes }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan catatan cepat");
        return;
      }
      const updated = { ...settings, quickNotes: data.quickNotes };
      setSettings(updated);
      onSettingsUpdated(updated);
      onNotify("success", "Catatan cepat kasir diperbarui");
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan catatan cepat");
    } finally {
      setSavingQuickNotes(false);
    }
  }

  async function handleAddQuickNote(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newQuickNote.trim();
    if (!trimmed) return;
    if (trimmed.length > 30) {
      onNotify("error", "Catatan cepat maksimal 30 karakter");
      return;
    }
    const current = settings.quickNotes ?? [];
    if (current.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
      onNotify("error", `Catatan "${trimmed}" sudah ada`);
      return;
    }
    if (current.length >= 12) {
      onNotify("error", "Maksimal 12 catatan cepat");
      return;
    }
    setNewQuickNote("");
    await persistQuickNotes([...current, trimmed]);
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onNotify("error", "Pilih file gambar (PNG, JPG, WebP, atau SVG)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify("error", "Ukuran file gambar maksimal 5MB");
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setSettings((prev) => ({ ...prev, storeLogo: dataUrl }));
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Gagal memproses gambar logo"
      );
    }
  }

  async function reloadUsers() {
    try {
      const res = await fetch("/api/users");
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users);
      }
    } catch {
      onNotify("error", "Gagal memuat daftar pengguna");
    }
  }

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setAddingUser(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, name, password, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menambah akun");
        return;
      }
      onNotify("success", `Akun "${data.user.username}" berhasil dibuat`);
      setUsername("");
      setName("");
      setPassword("");
      setRole("kasir");
      setShowAddUser(false);
      await reloadUsers();
    } catch {
      onNotify("error", "Koneksi gagal saat membuat akun");
    } finally {
      setAddingUser(false);
    }
  }

  async function handleResetPassword(id: number) {
    if (newPassword.length < 4) {
      onNotify("error", "Password baru minimal 4 karakter");
      return;
    }
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal ganti password");
        return;
      }
      onNotify("success", "Password berhasil diperbarui");
      setResetUserId(null);
      setNewPassword("");
    } catch {
      onNotify("error", "Koneksi gagal saat mengganti password");
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    setDeletingUser(true);
    try {
      const res = await fetch(`/api/users/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menghapus akun");
        return;
      }
      onNotify("success", `Akun "${deleteTarget.username}" dihapus`);
      setDeleteTarget(null);
      await reloadUsers();
    } catch {
      onNotify("error", "Koneksi gagal saat menghapus akun");
    } finally {
      setDeletingUser(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan pengaturan");
        return;
      }
      setSettings(data.settings);
      onSettingsUpdated(data.settings);
      if (data.settings?.storeName) {
        document.title = `${data.settings.storeName} — Kasir POS & Stok`;
      }
      onNotify("success", "Pengaturan berhasil disimpan");
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan pengaturan");
    } finally {
      setSavingSettings(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT: User Management */}
      <section className="lg:col-span-7 space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 text-base">
                Akun Kasir &amp; Admin
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Kelola akses login staf kasir dan pemilik.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddUser((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Tambah Akun</span>
            </button>
          </div>

          {showAddUser && (
            <form
              onSubmit={handleAddUser}
              className="p-5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <div>
                <label
                  htmlFor="add-user-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nama Lengkap
                </label>
                <input
                  id="add-user-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Budi (Kasir Sore)"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-700"
                />
              </div>

              <div>
                <label
                  htmlFor="add-user-username"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Username
                </label>
                <input
                  id="add-user-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="kasir2"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-700"
                />
              </div>

              <div>
                <label
                  htmlFor="add-user-password"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Password
                </label>
                <input
                  id="add-user-password"
                  type="password"
                  required
                  minLength={4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-700"
                />
              </div>

              <div>
                <label
                  htmlFor="add-user-role"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Role
                </label>
                <select
                  id="add-user-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:border-blue-700"
                >
                  <option value="kasir">Kasir</option>
                  <option value="admin">Admin</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddUser(false)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={addingUser}
                  className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-bold transition ${
                    addingUser
                      ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                      : "bg-blue-700 hover:bg-blue-800 text-white cursor-pointer"
                  }`}
                >
                  {addingUser ? "Menyimpan..." : "Buat Akun"}
                </button>
              </div>
            </form>
          )}

          {/* Users List */}
          <div className="divide-y divide-slate-200">
            {users.map((u) => (
              <div key={u.id} className="px-5 py-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">
                        {u.name}
                      </span>
                      <span
                        className={`inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-md uppercase whitespace-nowrap ${
                          u.role === "admin"
                            ? "bg-slate-900 text-white"
                            : "bg-blue-100 text-blue-900"
                        }`}
                      >
                        {u.role}
                      </span>
                      {u.id === currentUserId && (
                        <span className="text-xs text-emerald-800 font-semibold">
                          (Anda)
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-slate-600 mt-0.5">
                      @{u.username}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setResetUserId(resetUserId === u.id ? null : u.id);
                        setNewPassword("");
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Password</span>
                    </button>

                    {u.id !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(u)}
                        aria-label={`Hapus akun ${u.username}`}
                        className="w-9 h-9 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-300 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {resetUserId === u.id && (
                  <div className="flex items-center gap-2 pt-1">
                    <label htmlFor={`reset-pw-${u.id}`} className="sr-only">
                      Password baru untuk {u.username}
                    </label>
                    <input
                      id={`reset-pw-${u.id}`}
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Password baru (min. 4 karakter)"
                      className="flex-1 min-h-[38px] rounded-lg border border-blue-700 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleResetPassword(u.id)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      Simpan
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* RIGHT: Store Settings & Quiet System Details */}
      <section className="lg:col-span-5 space-y-4">
        <form
          onSubmit={handleSaveSettings}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-slate-800" aria-hidden="true" />
            <h2 className="font-bold text-slate-900 text-base">General</h2>
          </div>

          <div className="space-y-3.5">
            {/* Brand Logo Upload */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                Logo (tampil di pojok kiri atas &amp; halaman login)
              </span>
              <div className="flex items-center gap-3.5">
                <BrandLogo
                  logoUrl={settings.storeLogo}
                  storeName={settings.storeName}
                  size="lg"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={logoInputRef}
                    id="setting-store-logo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleLogoFileChange}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 transition cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {settings.storeLogo ? "Ganti Logo" : "Upload Logo"}
                    </span>
                  </button>
                  {settings.storeLogo && (
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, storeLogo: "" }))
                      }
                      className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-800 transition cursor-pointer whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-600 mt-1.5">
                Format PNG, JPG, WebP, atau SVG. Klik <strong>Simpan Pengaturan</strong> setelah mengganti logo.
              </p>
            </div>

            {/* Static QRIS Image Upload */}
            <div className="pt-2 border-t border-slate-100">
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                Gambar QRIS Toko (tampil di modal pembayaran QRIS kasir)
              </span>
              <div className="flex items-center gap-3.5">
                {settings.qrisImage ? (
                  <img
                    src={settings.qrisImage}
                    alt="QRIS Toko"
                    className="w-16 h-16 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
                    <QrCode className="w-6 h-6" aria-hidden="true" />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={qrisInputRef}
                    id="setting-qris-image"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleQrisFileChange}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => qrisInputRef.current?.click()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 transition cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {settings.qrisImage ? "Ganti QRIS" : "Upload QRIS"}
                    </span>
                  </button>
                  {settings.qrisImage && (
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, qrisImage: "" }))
                      }
                      className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-800 transition cursor-pointer whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-600 mt-1.5">
                Opsional. Upload gambar QRIS statis warung agar bisa langsung discan pembeli saat kasir memilih QRIS.
              </p>
            </div>

            <div>
              <label
                htmlFor="setting-store-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nama Usaha
              </label>
              <input
                id="setting-store-name"
                type="text"
                required
                value={settings.storeName}
                onChange={(e) =>
                  setSettings({ ...settings, storeName: e.target.value })
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="setting-store-address"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Alamat (tampil di struk)
              </label>
              <input
                id="setting-store-address"
                type="text"
                value={settings.storeAddress}
                onChange={(e) =>
                  setSettings({ ...settings, storeAddress: e.target.value })
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="setting-store-phone"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                No. WhatsApp / Telepon
              </label>
              <input
                id="setting-store-phone"
                type="text"
                value={settings.storePhone}
                onChange={(e) =>
                  setSettings({ ...settings, storePhone: e.target.value })
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="setting-receipt-footer"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Pesan Bawah Struk
              </label>
              <textarea
                id="setting-receipt-footer"
                rows={2}
                value={settings.receiptFooter}
                onChange={(e) =>
                  setSettings({ ...settings, receiptFooter: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-600 text-white text-sm font-semibold cursor-pointer"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>
              {savingSettings ? "Menyimpan..." : "Simpan Pengaturan"}
            </span>
          </button>
        </form>

        {/* Custom Quick Notes Manager */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                Catatan Cepat Kasir
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Tombol cepat di keranjang kasir (maksimal 12 item).
              </p>
            </div>
            <button
              type="button"
              disabled={savingQuickNotes}
              onClick={() =>
                persistQuickNotes([
                  "Pedas",
                  "Tidak Pedas",
                  "Pisah Kuah/Sambal",
                  "Kurangi Es",
                ])
              }
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
            >
              Reset Default
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {(settings.quickNotes ?? []).length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Belum ada catatan cepat. Tambahkan di bawah.
              </p>
            ) : (
              (settings.quickNotes ?? []).map((note) => (
                <span
                  key={note}
                  className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800"
                >
                  <span>{note}</span>
                  <button
                    type="button"
                    disabled={savingQuickNotes}
                    onClick={() =>
                      persistQuickNotes(
                        (settings.quickNotes ?? []).filter((n) => n !== note)
                      )
                    }
                    aria-label={`Hapus catatan cepat ${note}`}
                    className="p-0.5 rounded hover:bg-red-100 hover:text-red-700 text-slate-500 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))
            )}
          </div>

          <form onSubmit={handleAddQuickNote} className="flex gap-2">
            <input
              type="text"
              maxLength={30}
              value={newQuickNote}
              onChange={(e) => setNewQuickNote(e.target.value)}
              placeholder="Contoh: Tanpa Bawang, Extra Sambal..."
              className="flex-1 min-w-0 min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700"
            />
            <button
              type="submit"
              disabled={
                savingQuickNotes ||
                !newQuickNote.trim() ||
                (settings.quickNotes ?? []).length >= 12
              }
              className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Tambah
            </button>
          </form>
        </div>

        {/* Ojol Platform Manager */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3.5">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Platform Ojol (GoFood, GrabFood, ShopeeFood)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              <strong>Markup %</strong> menaikkan harga jual ojol otomatis
              (dibulatkan ke Rp 500, misal +25% untuk menutup komisi 20%).{" "}
              <strong>Komisi %</strong> adalah potongan platform pada laporan.
            </p>
          </div>

          <div className="space-y-2">
            {platformDraft.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Belum ada platform. Pilihan Sumber Order di kasir akan
                disembunyikan.
              </p>
            ) : (
              <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 px-0.5">
                <span className="flex-1 min-w-0">Nama Platform</span>
                <span className="w-24 shrink-0">Markup</span>
                <span className="w-24 shrink-0">Komisi</span>
                <span className="w-10 shrink-0" aria-hidden="true" />
              </div>
            )}
            {platformDraft.map((p, idx) => {
              const rowErr = platformErrors[idx];
              const rowErrMessages = [
                rowErr?.name,
                rowErr?.markup,
                rowErr?.commission,
              ].filter(Boolean);

              return (
                <div key={p.slug || `new-${idx}`} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Nama platform ${idx + 1}`}
                      aria-invalid={Boolean(rowErr?.name)}
                      maxLength={24}
                      value={p.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPlatformDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, name: val } : item
                          )
                        );
                        if (rowErr?.name) {
                          setPlatformErrors((prev) => ({
                            ...prev,
                            [idx]: { ...prev[idx], name: undefined },
                          }));
                        }
                      }}
                      placeholder="Contoh: GoFood"
                      className={`flex-1 min-w-0 min-h-[40px] rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 ${
                        rowErr?.name ? "border-red-600" : "border-slate-300"
                      }`}
                    />
                    <div className="relative w-24 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Markup ${p.name || "platform"} (persen)`}
                        aria-invalid={Boolean(rowErr?.markup)}
                        value={p.markupInput}
                        onChange={(e) => {
                          const val = sanitizePercentInput(e.target.value);
                          setPlatformDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, markupInput: val } : item
                            )
                          );
                          if (rowErr?.markup) {
                            setPlatformErrors((prev) => ({
                              ...prev,
                              [idx]: { ...prev[idx], markup: undefined },
                            }));
                          }
                        }}
                        onBlur={() => {
                          if (p.markupInput.trim() === "") {
                            setPlatformDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, markupInput: "0" }
                                  : item
                              )
                            );
                          }
                        }}
                        placeholder="0"
                        className={`w-full min-h-[40px] rounded-lg border pl-3 pr-7 py-2 text-sm font-mono text-slate-900 tabular-nums focus:border-blue-700 ${
                          rowErr?.markup ? "border-red-600" : "border-slate-300"
                        }`}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500"
                      >
                        %
                      </span>
                    </div>
                    <div className="relative w-24 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Komisi ${p.name || "platform"} (persen)`}
                        aria-invalid={Boolean(rowErr?.commission)}
                        value={p.commissionInput}
                        onChange={(e) => {
                          const val = sanitizePercentInput(e.target.value);
                          setPlatformDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, commissionInput: val }
                                : item
                            )
                          );
                          if (rowErr?.commission) {
                            setPlatformErrors((prev) => ({
                              ...prev,
                              [idx]: { ...prev[idx], commission: undefined },
                            }));
                          }
                        }}
                        onBlur={() => {
                          if (p.commissionInput.trim() === "") {
                            setPlatformDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, commissionInput: "0" }
                                  : item
                              )
                            );
                          }
                        }}
                        placeholder="20"
                        className={`w-full min-h-[40px] rounded-lg border pl-3 pr-7 py-2 text-sm font-mono text-slate-900 tabular-nums focus:border-blue-700 ${
                          rowErr?.commission
                            ? "border-red-600"
                            : "border-slate-300"
                        }`}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500"
                      >
                        %
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPlatformDraft((prev) =>
                          prev.filter((_, i) => i !== idx)
                        );
                        setPlatformErrors({});
                      }}
                      aria-label={`Hapus platform ${p.name}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  {rowErrMessages.length > 0 && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-red-700 pl-0.5"
                    >
                      {rowErrMessages.join(" ")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={platformDraft.length >= 8}
              onClick={() =>
                setPlatformDraft((prev) => [
                  ...prev,
                  {
                    slug: "",
                    name: "",
                    commissionInput: "20",
                    markupInput: "0",
                  },
                ])
              }
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-slate-700 hover:border-slate-500 hover:text-slate-900 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer"
            >
              + Tambah Platform
            </button>
            <button
              type="button"
              disabled={savingPlatforms}
              onClick={savePlatforms}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-600 text-white text-xs font-bold cursor-pointer"
            >
              {savingPlatforms ? "Menyimpan..." : "Simpan Platform"}
            </button>
          </div>
        </div>

        {/* Shift Closing Mode (Blind Count Toggle) */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-start justify-between gap-4">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Mode Hitung Buta (Tutup Kasir)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              Jika aktif, kasir mengisi jumlah uang fisik di laci terlebih
              dahulu tanpa melihat angka kas seharusnya, baru selisihnya
              ditampilkan.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(settings.blindShiftClose)}
            disabled={savingShiftMode}
            onClick={toggleBlindShiftClose}
            className="shrink-0 mt-0.5 cursor-pointer"
            aria-label="Aktifkan mode hitung buta saat tutup kasir"
          >
            <span
              className={`w-11 h-6 rounded-full p-0.5 transition flex items-center ${
                settings.blindShiftClose
                  ? "bg-blue-700 justify-end"
                  : "bg-slate-300 justify-start"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white block shadow-xs" />
            </span>
          </button>
        </div>

        {/* Quiet Collapsible System Storage Info (no developer jargon dominating owner UI) */}
        <details className="bg-white rounded-xl border border-slate-200 p-4 group">
          <summary className="list-none flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer select-none">
            <span>
              Penyimpanan Data:{" "}
              <strong className="text-slate-900">
                {dbMode === "postgres" ? "Cloud Aktif" : "Lokal Perangkat"}
              </strong>
            </span>
            <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180" />
          </summary>
          <p className="text-xs text-slate-600 leading-relaxed mt-2.5 pt-2.5 border-t border-slate-200">
            {dbMode === "postgres"
              ? "Data tersimpan aman di database cloud (PostgreSQL melalui DATABASE_URL) dan siap diakses dari banyak perangkat."
              : "Data tersimpan otomatis secara lokal di .local-data/db.json. Untuk sinkronisasi antar perangkat saat online, hubungkan DATABASE_URL di server deployment."}
          </p>
        </details>
      </section>

      {/* Consistent Delete Confirmation Modal */}
      <ConfirmModal
        open={deleteTarget !== null}
        title={deleteTarget ? `Hapus akun "${deleteTarget.username}"?` : ""}
        description={
          deleteTarget
            ? `Akun ${deleteTarget.name} (@${deleteTarget.username}) tidak lagi bisa masuk ke aplikasi kasir.`
            : ""
        }
        confirmLabel="Ya, Hapus Akun"
        tone="danger"
        loading={deletingUser}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteUser}
      />
    </div>
  );
}
