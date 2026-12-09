import crypto from "crypto";
import { cookies } from "next/headers";
import type { SessionUser } from "./types";

export const SESSION_COOKIE_NAME = "warung_pos_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SECRET environment variable wajib diatur di mode production"
    );
  }
  return "warung-pos-local-dev-secret-change-in-production";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

interface SessionPayload extends SessionUser {
  iat: number;
  exp: number;
}

export function signSessionToken(user: SessionUser): string {
  const now = Date.now();
  const payload: SessionPayload = {
    ...user,
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

function parseSessionToken(
  token: string
): { user: SessionUser; iat: number } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    const expected = crypto
      .createHmac("sha256", getAuthSecret())
      .update(encoded)
      .digest("base64url");

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;

    if (!payload.exp || Date.now() > payload.exp) return null;
    if (!payload.userId || !payload.username || !payload.role || !payload.name) {
      return null;
    }

    return {
      user: {
        userId: payload.userId,
        storeId: typeof payload.storeId === "number" && payload.storeId > 0 ? payload.storeId : 1,
        username: payload.username,
        email: typeof payload.email === "string" ? payload.email : undefined,
        name: payload.name,
        role: payload.role,
      },
      iat: typeof payload.iat === "number" ? payload.iat : 0,
    };
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string): SessionUser | null {
  return parseSessionToken(token)?.user ?? null;
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const parsed = parseSessionToken(token);
  if (!parsed) return null;

  // Validasi ke database agar akun yang dinonaktifkan, dihapus, berubah role, ganti password, atau warungnya dinonaktifkan langsung logout
  const { getDb } = await import("./db");
  const db = getDb();
  const dbUser = await db.findUserById(parsed.user.userId);
  if (!dbUser || dbUser.isActive === false) return null;
  if (dbUser.role !== parsed.user.role) return null;

  if (dbUser.role !== "superadmin") {
    const store = await db.getStoreById(dbUser.storeId);
    if (!store || store.isActive === false) return null;
    if (store.expiresAt && new Date(store.expiresAt).getTime() < Date.now()) {
      return null;
    }
  }

  if (dbUser.passwordChangedAt) {
    const changedAtMs = new Date(dbUser.passwordChangedAt).getTime();
    if (!Number.isNaN(changedAtMs) && parsed.iat < changedAtMs) {
      return null;
    }
  }

  return {
    userId: dbUser.id,
    storeId: dbUser.storeId,
    username: dbUser.username,
    email: dbUser.email || undefined,
    name: dbUser.name,
    role: dbUser.role,
  };
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = signSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
