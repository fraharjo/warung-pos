"use client";

import { useRef, useState } from "react";
import {
  UserPlus,
  KeyRound,
  Store,
  Save,
  ChevronDown,
  Upload,
  X,
  QrCode,
  Bike,
  Sliders,
  Users,
  Receipt,
  UserX,
  UserCheck,
  Trash2,
  ToggleRight,
  Mail,
  Crown,
  MessageCircle,
} from "lucide-react";
import { formatDateShortID } from "@/lib/format";
import { resizeImageFileToDataUrl } from "@/lib/image-client";
import type {
  PlatformConfig,
  StorePlan,
  StoreSettings,
  User,
  UserRole,
} from "@/lib/types";
import { ConfirmModal } from "../ConfirmModal";
import { BrandLogo } from "../BrandLogo";

type SettingsSubTab = "profile" | "features" | "platforms" | "pos" | "users";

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
  storePlan?: StorePlan;
  storeExpiresAt?: string | null;
  supportWa?: string;
  onSettingsUpdated: (settings: StoreSettings) => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

const SUB_TABS: Array<{
  id: SettingsSubTab;
  label: string;
  icon: typeof Store;
}> = [
  { id: "profile", label: "Profil & Struk", icon: Store },
  { id: "features", label: "Fitur Aplikasi", icon: ToggleRight },
  { id: "platforms", label: "Platform Ojol", icon: Bike },
  { id: "pos", label: "Kasir & Shift", icon: Sliders },
  { id: "users", label: "Pengguna", icon: Users },
];

export function UsersSettingsSection({
  currentUserId,
  initialUsers,
  initialSettings,
  dbMode,
  storePlan = "lifetime",
  storeExpiresAt = null,
  supportWa = "",
  onSettingsUpdated,
  onNotify,
}: UsersSettingsSectionProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>("profile");
  const [users, setUsers] = useState<User[]>(initialUsers);
  const [settings, setSettings] = useState<StoreSettings>(initialSettings);

  // Add user form
  const [showAddUser, setShowAddUser] = useState(false);
  const [username, setUsername] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("kasir");
  const [userFormErrors, setUserFormErrors] = useState<{
    name?: string;
    username?: string;
    email?: string;
    password?: string;
  }>({});
  const [addingUser, setAddingUser] = useState(false);

  // Reset password & edit email inline
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [editEmailUserId, setEditEmailUserId] = useState<number | null>(null);
  const [editEmailValue, setEditEmailValue] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);

  // Deactivate & Delete user confirmation
  const [deactivateTarget, setDeactivateTarget] = useState<User | null>(null);
  const [updatingUserStatus, setUpdatingUserStatus] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Store settings saving
  const [savingSettings, setSavingSettings] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const qrisInputRef = useRef<HTMLInputElement | null>(null);

  // Quick notes manager
  const [newQuickNote, setNewQuickNote] = useState("");
  const [savingQuickNotes, setSavingQuickNotes] = useState(false);

  // Blind shift close toggle
  const [savingShiftMode, setSavingShiftMode] = useState(false);

  // Feature flags draft & saving
  const [featureDraft, setFeatureDraft] = useState({
    enableShift: initialSettings.enableShift !== false,
    enableStock: initialSettings.enableStock !== false,
    enableOjol: initialSettings.enableOjol !== false,
  });
  const [savingFeatures, setSavingFeatures] = useState(false);

  async function handleSaveFeatures() {
    setSavingFeatures(true);
    try {
      const res = await fetch("/api/settings/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(featureDraft),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan pengaturan fitur");
        return;
      }
      setSettings(data.settings);
      onSettingsUpdated(data.settings);
      onNotify("success", "Pengaturan fitur aplikasi diperbarui");
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan pengaturan fitur");
    } finally {
      setSavingFeatures(false);
    }
  }

  // Ojol platform manager (string-backed inputs to avoid leading-zero bugs)
  interface PlatformDraftRow {
    slug: string;
    name: string;
    markupInput: string;
    commissionInput: string;
    isActive: boolean;
    isNew?: boolean;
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
      isActive: p.isActive !== false,
      isNew: false,
    }));
  }

  const [platformDraft, setPlatformDraft] = useState<PlatformDraftRow[]>(() =>
    toDraftRows(initialSettings.platforms ?? [])
  );
  const [platformErrors, setPlatformErrors] = useState<
    Record<number, PlatformRowErrors>
  >({});
  const [savingPlatforms, setSavingPlatforms] = useState(false);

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
      onNotify("success", "Pengaturan profil & struk disimpan");
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan pengaturan");
    } finally {
      setSavingSettings(false);
    }
  }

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
          isActive: row.isActive,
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
    const errs: {
      name?: string;
      username?: string;
      email?: string;
      password?: string;
    } = {};
    const trimmedName = name.trim();
    const trimmedUser = username.trim();
    const trimmedEmail = userEmail.trim().toLowerCase();
    if (!trimmedName) {
      errs.name = "Nama lengkap wajib diisi.";
    } else if (trimmedName.length > 80) {
      errs.name = "Nama lengkap maksimal 80 karakter.";
    }
    if (!trimmedUser) {
      errs.username = "Username wajib diisi.";
    } else if (trimmedUser.length < 3 || trimmedUser.length > 40) {
      errs.username = "Username harus 3–40 karakter.";
    } else if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUser)) {
      errs.username =
        "Username hanya boleh huruf, angka, titik, garis bawah, atau strip.";
    }
    if (
      trimmedEmail &&
      (trimmedEmail.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail))
    ) {
      errs.email = "Format email tidak valid.";
    }
    if (!password) {
      errs.password = "Password wajib diisi.";
    } else if (password.length < 4 || password.length > 128) {
      errs.password = "Password harus 4–128 karakter.";
    }
    if (errs.name || errs.username || errs.email || errs.password) {
      setUserFormErrors(errs);
      return;
    }
    setUserFormErrors({});
    setAddingUser(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: trimmedUser,
          email: trimmedEmail,
          name: trimmedName,
          password,
          role,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menambah akun");
        return;
      }
      onNotify("success", `Akun "${data.user.username}" berhasil dibuat`);
      setUsername("");
      setUserEmail("");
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

  async function handleSaveUserEmail(id: number) {
    const trimmed = editEmailValue.trim().toLowerCase();
    if (
      trimmed &&
      (trimmed.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))
    ) {
      onNotify("error", "Format email tidak valid");
      return;
    }
    setSavingEmail(true);
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify("error", data.error || "Gagal menyimpan email");
        return;
      }
      onNotify("success", trimmed ? "Email akun diperbarui" : "Email akun dihapus");
      setEditEmailUserId(null);
      setEditEmailValue("");
      await reloadUsers();
    } catch {
      onNotify("error", "Koneksi gagal saat menyimpan email");
    } finally {
      setSavingEmail(false);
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

  async function setUserActiveStatus(target: User, nextActive: boolean) {
    setUpdatingUserStatus(true);
    try {
      const res = await fetch(`/api/users/${target.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify("error", data.error || "Gagal mengubah status akun");
        return;
      }
      onNotify(
        "success",
        nextActive
          ? `Akun "${target.username}" diaktifkan kembali`
          : `Akun "${target.username}" dinonaktifkan`
      );
      setDeactivateTarget(null);
      await reloadUsers();
    } catch {
      onNotify("error", "Koneksi gagal saat mengubah status akun");
    } finally {
      setUpdatingUserStatus(false);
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
      onNotify("success", `Akun "${deleteTarget.username}" dihapus permanen`);
      setDeleteTarget(null);
      await reloadUsers();
    } catch {
      onNotify("error", "Koneksi gagal saat menghapus akun");
    } finally {
      setDeletingUser(false);
    }
  }

  const visibleSubTabs = SUB_TABS.filter((tab) => {
    if (tab.id === "platforms" && settings.enableOjol === false) return false;
    return true;
  });

  const effectiveSubTab: SettingsSubTab = visibleSubTabs.some(
    (t) => t.id === subTab
  )
    ? subTab
    : "profile";

  const isSimplePreset =
    !featureDraft.enableShift && !featureDraft.enableStock;
  const isFullPreset =
    featureDraft.enableShift &&
    featureDraft.enableStock &&
    featureDraft.enableOjol;

  return (
    <div className="space-y-5">
      {/* Sub-tabs Bar */}
      <div
        role="tablist"
        aria-label="Sub-menu Pengaturan"
        className="bg-white rounded-xl border border-slate-200 p-1.5 flex items-center gap-1 overflow-x-auto"
      >
        {visibleSubTabs.map((tab) => {
          const Icon = tab.icon;
          const active = effectiveSubTab === tab.id;
          const label =
            tab.id === "pos" && settings.enableShift === false
              ? "Kasir"
              : tab.label;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[40px] flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                active
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: PROFIL & STRUK (with Live Receipt Preview) */}
      {effectiveSubTab === "profile" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-bold text-slate-900 text-base">
                Profil Warung &amp; Header Struk
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Informasi ini tampil pada header aplikasi, layar login, modal QRIS, dan struk belanja.
              </p>
            </div>

            <div className="p-5 space-y-4">
              {/* Brand Logo Upload */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  Logo Usaha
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
              </div>

              {/* Static QRIS Image Upload */}
              <div className="pt-3 border-t border-slate-100">
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  Gambar QRIS Statis Toko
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
                  Tampil di modal pembayaran QRIS kasir agar langsung bisa discan pembeli.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-100">
                <div className="sm:col-span-2">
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
                    maxLength={80}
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
                    maxLength={150}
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
                    maxLength={40}
                    value={settings.storePhone}
                    onChange={(e) =>
                      setSettings({ ...settings, storePhone: e.target.value })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="setting-receipt-footer"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Pesan Bawah Struk
                  </label>
                  <textarea
                    id="setting-receipt-footer"
                    rows={2}
                    maxLength={200}
                    value={settings.receiptFooter}
                    onChange={(e) =>
                      setSettings({ ...settings, receiptFooter: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700"
                  />
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                  <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 cursor-pointer hover:border-slate-300 transition">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900">
                        Cetak Tiket Dapur (Captain Order)
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        Mode cetak 2 langkah untuk 1 printer termal (58mm/80mm):
                        cetak Struk Pelanggan dulu lalu berhenti biar mudah
                        disobek, kemudian 1 klik lanjut cetak Tiket Dapur tanpa
                        harga.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.enableKitchenTicket)}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          enableKitchenTicket: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[40px] inline-flex items-center justify-center gap-2 py-2 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-600 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>
                  {savingSettings ? "Menyimpan..." : "Simpan Pengaturan"}
                </span>
              </button>
            </div>
          </form>

          {/* Live 58mm Thermal Receipt Preview */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Preview Struk (58mm)
                </h3>
              </div>

              <div className="p-5 bg-slate-50">
                <div className="mx-auto max-w-[260px] bg-white border border-dashed border-slate-300 rounded-lg p-4 font-mono text-[11px] text-slate-900 shadow-xs">
                  <div className="text-center pb-2.5 border-b border-dashed border-slate-300">
                    <div className="font-bold text-xs uppercase tracking-wide">
                      {settings.storeName || "NAMA WARUNG"}
                    </div>
                    {settings.storeAddress && (
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        {settings.storeAddress}
                      </div>
                    )}
                    {settings.storePhone && (
                      <div className="text-[10px] text-slate-600">
                        Telp: {settings.storePhone}
                      </div>
                    )}
                  </div>

                  <div className="py-2 border-b border-dashed border-slate-300 space-y-0.5 text-[10px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">No Order</span>
                      <span className="font-semibold">ORD-261203-001</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Kasir</span>
                      <span>Kasir 1</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pelanggan</span>
                      <span>Meja 3</span>
                    </div>
                  </div>

                  <div className="py-2 border-b border-dashed border-slate-300 space-y-1.5 text-[10px]">
                    <div>
                      <div className="font-semibold">Ayam Bakar (Paha)</div>
                      <div className="text-slate-500 italic">* Pedas</div>
                      <div className="flex justify-between">
                        <span>2 x Rp 15.000</span>
                        <span className="font-semibold">Rp 30.000</span>
                      </div>
                    </div>
                    <div>
                      <div className="font-semibold">Es Teh Manis</div>
                      <div className="flex justify-between">
                        <span>2 x Rp 5.000</span>
                        <span className="font-semibold">Rp 10.000</span>
                      </div>
                    </div>
                  </div>

                  <div className="py-2 border-b border-dashed border-slate-300 space-y-0.5 text-[10px]">
                    <div className="flex justify-between text-xs font-bold">
                      <span>TOTAL</span>
                      <span>Rp 40.000</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Bayar (Tunai)</span>
                      <span>Rp 50.000</span>
                    </div>
                    <div className="flex justify-between font-bold">
                      <span>Kembali</span>
                      <span>Rp 10.000</span>
                    </div>
                  </div>

                  <div className="pt-2.5 text-center text-[10px] text-slate-600">
                    {settings.receiptFooter || "Terima kasih!"}
                  </div>

                  {settings.enableKitchenTicket && (
                    <>
                      <div className="my-3 flex items-center gap-1.5 text-[9px] text-slate-500">
                        <div className="flex-1 border-t border-dashed border-slate-400" />
                        <span className="font-bold tracking-wider">✂ POTONG</span>
                        <div className="flex-1 border-t border-dashed border-slate-400" />
                      </div>

                      <div className="text-center pb-2 border-b border-dashed border-slate-300">
                        <div className="inline-block border border-slate-900 px-2 py-0.5 font-bold text-[11px] tracking-widest">
                          TIKET DAPUR
                        </div>
                        <div className="mt-1.5 flex justify-between text-[10px]">
                          <span className="font-bold">ORD-261203-001</span>
                          <span className="text-slate-600">12:30 WIB</span>
                        </div>
                        <div className="mt-1 rounded bg-slate-900 text-white py-0.5 px-1.5 font-bold text-[10px]">
                          MEJA 3
                        </div>
                      </div>

                      <div className="pt-2 space-y-1.5 text-[11px]">
                        <div>
                          <div className="font-bold">2× Ayam Bakar (Paha)</div>
                          <div className="text-[10px] text-slate-700 pl-3 font-semibold">
                            * Pedas
                          </div>
                        </div>
                        <div className="font-bold">2× Es Teh Manis</div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Paket & Masa Aktif */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-600" aria-hidden="true" />
                  <h3 className="font-bold text-slate-900 text-sm">
                    Paket &amp; Masa Aktif
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                    storePlan === "lifetime"
                      ? "bg-slate-900 text-white"
                      : storePlan === "pro"
                      ? "bg-blue-100 text-blue-900"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {storePlan === "lifetime"
                    ? "Selamanya"
                    : storePlan === "pro"
                    ? "Pro"
                    : "Trial"}
                </span>
              </div>

              <div className="p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Status Paket</span>
                  <span className="font-bold text-slate-900">
                    {storePlan === "lifetime"
                      ? "Aktif Selamanya (Lifetime)"
                      : storePlan === "pro"
                      ? "Langganan Pro"
                      : "Masa Uji Coba (Trial)"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Berlaku Sampai</span>
                  <span className="font-semibold text-slate-900">
                    {storeExpiresAt
                      ? formatDateShortID(storeExpiresAt.slice(0, 10))
                      : "Tanpa batas waktu"}
                  </span>
                </div>

                {storeExpiresAt && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Sisa Masa Aktif</span>
                    <span
                      className={`font-bold tabular-nums ${
                        Math.ceil(
                          (new Date(storeExpiresAt).getTime() - Date.now()) /
                            (24 * 60 * 60 * 1000)
                        ) <= 5
                          ? "text-amber-700"
                          : "text-emerald-700"
                      }`}
                    >
                      {Math.max(
                        0,
                        Math.ceil(
                          (new Date(storeExpiresAt).getTime() - Date.now()) /
                            (24 * 60 * 60 * 1000)
                        )
                      )}{" "}
                      hari lagi
                    </span>
                  </div>
                )}

                {storePlan !== "lifetime" && supportWa.trim() && (() => {
                  const digits = supportWa.replace(/[^0-9]/g, "");
                  const waNum = digits.startsWith("0")
                    ? `62${digits.slice(1)}`
                    : digits;
                  const waText = encodeURIComponent(
                    `Halo, saya ingin perpanjang / upgrade langganan untuk ${settings.storeName}.`
                  );
                  return (
                    <a
                      href={
                        waNum
                          ? `https://wa.me/${waNum}?text=${waText}`
                          : undefined
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold px-3 py-2 transition"
                    >
                      <MessageCircle className="w-4 h-4" aria-hidden="true" />
                      <span>Perpanjang via WA ({supportWa.trim()})</span>
                    </a>
                  );
                })()}
              </div>
            </div>

            {/* Quiet Storage Info */}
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
          </div>
        </div>
      )}

      {/* SUB-TAB: FITUR APLIKASI */}
      {effectiveSubTab === "features" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden max-w-3xl">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 text-base">
                Fitur &amp; Mode Aplikasi
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Sembunyikan fitur yang belum dibutuhkan agar tampilan kasir &amp; admin tetap simpel, lalu aktifkan kembali kapan saja.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setFeatureDraft((prev) => ({
                    ...prev,
                    enableShift: false,
                    enableStock: false,
                  }))
                }
                className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                  isSimplePreset
                    ? "bg-blue-50 border-blue-700 text-blue-800"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                Preset Simpel
              </button>
              <button
                type="button"
                onClick={() =>
                  setFeatureDraft({
                    enableShift: true,
                    enableStock: true,
                    enableOjol: true,
                  })
                }
                className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                  isFullPreset
                    ? "bg-blue-50 border-blue-700 text-blue-800"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                Preset Lengkap
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {/* Toggle 1: Shift Kasir */}
            <div className="p-5 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Buka &amp; Tutup Kasir (Shift)
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Wajibkan kasir mengisi modal awal uang di laci, mencatat kas keluar, dan rekonsiliasi uang fisik saat tutup kasir.{" "}
                  <strong>Jika dimatikan:</strong> kasir langsung masuk ke layar pilih menu tanpa modal Buka Kasir.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={featureDraft.enableShift}
                aria-label="Aktifkan fitur Buka & Tutup Kasir"
                onClick={() =>
                  setFeatureDraft((prev) => ({
                    ...prev,
                    enableShift: !prev.enableShift,
                  }))
                }
                className="shrink-0 mt-0.5 cursor-pointer"
              >
                <span
                  className={`w-11 h-6 rounded-full p-0.5 transition flex items-center ${
                    featureDraft.enableShift
                      ? "bg-emerald-700 justify-end"
                      : "bg-slate-300 justify-start"
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white block shadow-xs" />
                </span>
              </button>
            </div>

            {/* Toggle 2: Stok Menu */}
            <div className="p-5 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Manajemen Stok Menu
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Lacak sisa porsi menu harian, potong stok otomatis saat terjual, dan tahan pesanan saat stok habis.{" "}
                  <strong>Jika dimatikan:</strong> tab Stok Menu disembunyikan dan semua menu aktif bebas dipesan tanpa batas stok.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={featureDraft.enableStock}
                aria-label="Aktifkan fitur Manajemen Stok Menu"
                onClick={() =>
                  setFeatureDraft((prev) => ({
                    ...prev,
                    enableStock: !prev.enableStock,
                  }))
                }
                className="shrink-0 mt-0.5 cursor-pointer"
              >
                <span
                  className={`w-11 h-6 rounded-full p-0.5 transition flex items-center ${
                    featureDraft.enableStock
                      ? "bg-emerald-700 justify-end"
                      : "bg-slate-300 justify-start"
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white block shadow-xs" />
                </span>
              </button>
            </div>

            {/* Toggle 3: Order Ojol */}
            <div className="p-5 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Order Ojol (GoFood, GrabFood, ShopeeFood)
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Tampilkan tab Ojol di layar kasir, markup harga otomatis, rincian komisi platform, dan pengaturan platform ojol.{" "}
                  <strong>Jika dimatikan:</strong> kasir fokus melayani pesanan langsung (Tunai &amp; QRIS).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={featureDraft.enableOjol}
                aria-label="Aktifkan fitur Order Ojol"
                onClick={() =>
                  setFeatureDraft((prev) => ({
                    ...prev,
                    enableOjol: !prev.enableOjol,
                  }))
                }
                className="shrink-0 mt-0.5 cursor-pointer"
              >
                <span
                  className={`w-11 h-6 rounded-full p-0.5 transition flex items-center ${
                    featureDraft.enableOjol
                      ? "bg-emerald-700 justify-end"
                      : "bg-slate-300 justify-start"
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white block shadow-xs" />
                </span>
              </button>
            </div>
          </div>

          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
            <button
              type="button"
              disabled={savingFeatures}
              onClick={handleSaveFeatures}
              className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-600 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{savingFeatures ? "Menyimpan..." : "Simpan Fitur"}</span>
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: PLATFORM OJOL */}
      {effectiveSubTab === "platforms" && settings.enableOjol !== false && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden max-w-3xl">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-bold text-slate-900 text-base">
              Platform Ojol (GoFood, GrabFood, ShopeeFood)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              <strong>Markup %</strong> menaikkan harga jual ojol otomatis (dibulatkan ke Rp 500).{" "}
              <strong>Komisi %</strong> adalah potongan platform pada laporan. Nonaktifkan platform (alih-alih hapus) agar riwayat laporan tetap rapi.
            </p>
          </div>

          <div className="p-5 space-y-3">
            {platformDraft.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Belum ada platform. Pilihan mode Ojol di kasir akan disembunyikan.
              </p>
            ) : (
              <div className="hidden sm:flex items-center gap-2 text-[11px] font-semibold text-slate-500 px-0.5">
                <span className="flex-1 min-w-0">Nama Platform</span>
                <span className="w-24 shrink-0">Markup</span>
                <span className="w-24 shrink-0">Komisi</span>
                <span className="w-36 shrink-0 text-right">Status &amp; Aksi</span>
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
                <div
                  key={p.slug || `new-${idx}`}
                  className={`space-y-1.5 rounded-lg p-2 -mx-2 transition ${
                    !p.isActive ? "bg-slate-50/90 opacity-75" : ""
                  }`}
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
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
                      className={`flex-1 min-w-[140px] min-h-[40px] rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 ${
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
                        className={`w-full min-h-[40px] rounded-lg border bg-white pl-3 pr-7 py-2 text-sm font-mono text-slate-900 tabular-nums focus:border-blue-700 ${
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
                        className={`w-full min-h-[40px] rounded-lg border bg-white pl-3 pr-7 py-2 text-sm font-mono text-slate-900 tabular-nums focus:border-blue-700 ${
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

                    <div className="w-36 shrink-0 flex items-center justify-end gap-2">
                      {!p.isNew && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={p.isActive}
                          aria-label={`${p.isActive ? "Nonaktifkan" : "Aktifkan"} platform ${p.name}`}
                          onClick={() =>
                            setPlatformDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, isActive: !item.isActive }
                                  : item
                              )
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition flex items-center ${
                              p.isActive
                                ? "bg-emerald-700 justify-end"
                                : "bg-slate-300 justify-start"
                            }`}
                            aria-hidden="true"
                          >
                            <span className="w-4 h-4 rounded-full bg-white block" />
                          </span>
                          <span>{p.isActive ? "Aktif" : "Nonaktif"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPlatformDraft((prev) =>
                            prev.filter((_, i) => i !== idx)
                          );
                          setPlatformErrors({});
                        }}
                        aria-label={`Hapus platform ${p.name || idx + 1}`}
                        title="Hapus platform"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-300 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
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

          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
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
                    isActive: true,
                    isNew: true,
                  },
                ])
              }
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-dashed border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:border-slate-500 hover:text-slate-900 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer"
            >
              + Tambah Platform
            </button>
            <button
              type="button"
              disabled={savingPlatforms}
              onClick={savePlatforms}
              className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-600 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>
                {savingPlatforms ? "Menyimpan..." : "Simpan Platform"}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: KASIR & SHIFT */}
      {effectiveSubTab === "pos" && (
        <div className="space-y-4 max-w-3xl">
          {/* Custom Quick Notes Manager */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-slate-900 text-base">
                  Catatan Cepat Kasir
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Tombol cepat saat mengisi catatan item di keranjang kasir (maksimal 12 item).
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

            <div className="p-5 space-y-4">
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
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  Tambah
                </button>
              </form>
            </div>
          </div>

          {/* Blind Shift Close Mode */}
          {settings.enableShift !== false && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-bold text-slate-900 text-base">
                  Mode Hitung Buta (Tutup Kasir)
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Jika aktif, kasir mengisi jumlah uang fisik di laci terlebih dahulu tanpa melihat angka kas seharusnya, baru selisihnya ditampilkan setelah diinput.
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
          )}
        </div>
      )}

      {/* SUB-TAB 4: PENGGUNA */}
      {effectiveSubTab === "users" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden max-w-3xl">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 text-base">
                Akun Kasir &amp; Admin
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Nonaktifkan akun staf yang sudah tidak bekerja (alih-alih hapus) agar nama kasir pada riwayat order &amp; shift tetap tercatat.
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
              noValidate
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
                  maxLength={80}
                  aria-invalid={Boolean(userFormErrors.name)}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (userFormErrors.name) {
                      setUserFormErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  placeholder="Contoh: Budi (Kasir Sore)"
                  className={`w-full min-h-[40px] rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 ${
                    userFormErrors.name
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
                {userFormErrors.name && (
                  <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                    {userFormErrors.name}
                  </p>
                )}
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
                  maxLength={40}
                  aria-invalid={Boolean(userFormErrors.username)}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ""));
                    if (userFormErrors.username) {
                      setUserFormErrors((prev) => ({
                        ...prev,
                        username: undefined,
                      }));
                    }
                  }}
                  placeholder="kasir2"
                  className={`w-full min-h-[40px] rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 ${
                    userFormErrors.username
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
                {userFormErrors.username && (
                  <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                    {userFormErrors.username}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="add-user-email"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Email <span className="font-normal text-slate-500">(opsional — untuk Lupa Password &amp; Kirim Laporan)</span>
                </label>
                <input
                  id="add-user-email"
                  type="email"
                  maxLength={120}
                  aria-invalid={Boolean(userFormErrors.email)}
                  value={userEmail}
                  onChange={(e) => {
                    setUserEmail(e.target.value);
                    if (userFormErrors.email) {
                      setUserFormErrors((prev) => ({
                        ...prev,
                        email: undefined,
                      }));
                    }
                  }}
                  placeholder="nama@email.com"
                  className={`w-full min-h-[40px] rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 ${
                    userFormErrors.email
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
                {userFormErrors.email && (
                  <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                    {userFormErrors.email}
                  </p>
                )}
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
                  maxLength={128}
                  aria-invalid={Boolean(userFormErrors.password)}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (userFormErrors.password) {
                      setUserFormErrors((prev) => ({
                        ...prev,
                        password: undefined,
                      }));
                    }
                  }}
                  placeholder="Minimal 4 karakter"
                  className={`w-full min-h-[40px] rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 ${
                    userFormErrors.password
                      ? "border-red-600 focus:border-red-600"
                      : "border-slate-300 focus:border-blue-700"
                  }`}
                />
                {userFormErrors.password && (
                  <p role="alert" className="text-xs font-medium text-red-700 mt-1">
                    {userFormErrors.password}
                  </p>
                )}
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
                      : "bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                  }`}
                >
                  {addingUser ? "Menyimpan..." : "Buat Akun"}
                </button>
              </div>
            </form>
          )}

          {/* Users List */}
          <div className="divide-y divide-slate-200">
            {users.map((u) => {
              const isUserActive = u.isActive !== false;
              return (
                <div
                  key={u.id}
                  className={`px-5 py-4 space-y-3 ${
                    !isUserActive ? "bg-slate-50/80" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-bold text-sm ${
                            isUserActive
                              ? "text-slate-900"
                              : "text-slate-500 line-through"
                          }`}
                        >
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
                        {!isUserActive && (
                          <span className="inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-md bg-red-100 text-red-800 whitespace-nowrap">
                            Nonaktif
                          </span>
                        )}
                        {u.id === currentUserId && (
                          <span className="text-xs text-emerald-800 font-semibold">
                            (Anda)
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>@{u.username}</span>
                        {u.email ? (
                          <span className="font-sans text-slate-500">
                            · {u.email}
                          </span>
                        ) : (
                          <span className="font-sans text-slate-400 italic">
                            · belum ada email
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (editEmailUserId === u.id) {
                            setEditEmailUserId(null);
                            setEditEmailValue("");
                          } else {
                            setEditEmailUserId(u.id);
                            setEditEmailValue(u.email || "");
                            setResetUserId(null);
                          }
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Email</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setResetUserId(resetUserId === u.id ? null : u.id);
                          setNewPassword("");
                          setEditEmailUserId(null);
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Password</span>
                      </button>

                      {u.id !== currentUserId && (
                        <>
                          {isUserActive ? (
                            <button
                              type="button"
                              disabled={updatingUserStatus || deletingUser}
                              onClick={() => setDeactivateTarget(u)}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <UserX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Nonaktifkan</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={updatingUserStatus || deletingUser}
                              onClick={() => setUserActiveStatus(u, true)}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Aktifkan</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={updatingUserStatus || deletingUser}
                            onClick={() => setDeleteTarget(u)}
                            aria-label={`Hapus permanen akun ${u.username}`}
                            title="Hapus permanen akun"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-300 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {editEmailUserId === u.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <label htmlFor={`edit-email-${u.id}`} className="sr-only">
                        Email untuk {u.username}
                      </label>
                      <input
                        id={`edit-email-${u.id}`}
                        type="email"
                        maxLength={120}
                        value={editEmailValue}
                        onChange={(e) => setEditEmailValue(e.target.value)}
                        placeholder="nama@email.com (kosongkan untuk hapus)"
                        className="flex-1 min-h-[38px] rounded-lg border border-blue-700 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        disabled={savingEmail}
                        onClick={() => handleSaveUserEmail(u.id)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        {savingEmail ? "..." : "Simpan"}
                      </button>
                    </div>
                  )}

                  {resetUserId === u.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <label htmlFor={`reset-pw-${u.id}`} className="sr-only">
                        Password baru untuk {u.username}
                      </label>
                      <input
                        id={`reset-pw-${u.id}`}
                        type="password"
                        minLength={4}
                        maxLength={128}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Password baru (min. 4 karakter)"
                        className="flex-1 min-h-[38px] rounded-lg border border-blue-700 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-500"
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
              );
            })}
          </div>
        </div>
      )}

      {/* Deactivate User Confirmation Modal */}
      <ConfirmModal
        open={deactivateTarget !== null}
        title={
          deactivateTarget
            ? `Nonaktifkan akun "${deactivateTarget.username}"?`
            : ""
        }
        description={
          deactivateTarget
            ? `Akun ${deactivateTarget.name} (@${deactivateTarget.username}) akan langsung keluar dan tidak bisa login lagi, tetapi riwayat order & shift atas namanya tetap aman. Akun bisa diaktifkan kembali kapan saja.`
            : ""
        }
        confirmLabel="Ya, Nonaktifkan"
        tone="danger"
        loading={updatingUserStatus}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => {
          if (deactivateTarget) {
            setUserActiveStatus(deactivateTarget, false);
          }
        }}
      />

      {/* Permanent Delete User Confirmation Modal */}
      <ConfirmModal
        open={deleteTarget !== null}
        title={
          deleteTarget ? `Hapus permanen akun "${deleteTarget.username}"?` : ""
        }
        description={
          deleteTarget
            ? `Akun ${deleteTarget.name} (@${deleteTarget.username}) akan dihapus permanen dan tidak bisa dikembalikan. Jika staf sudah pernah mencatat transaksi dan hanya ingin mencabut aksesnya, disarankan pakai Nonaktifkan.`
            : ""
        }
        confirmLabel="Ya, Hapus Permanen"
        tone="danger"
        loading={deletingUser}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteUser}
      />
    </div>
  );
}
