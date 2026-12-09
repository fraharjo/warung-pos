import { NextResponse } from "next/server";
import { getSession } from "./auth";
import { AppError } from "./errors";
import type { SessionUser } from "./types";

export async function requireAuth(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    throw new AppError("Silakan login terlebih dahulu", 401);
  }
  return session;
}

export async function requireAdmin(): Promise<SessionUser> {
  const session = await requireAuth();
  if (session.role !== "admin" && session.role !== "superadmin") {
    throw new AppError("Akses ditolak: khusus Admin", 403);
  }
  return session;
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  const session = await requireAuth();
  if (session.role !== "superadmin") {
    throw new AppError("Akses ditolak: khusus Super Admin", 403);
  }
  return session;
}

function isAppError(err: unknown): err is AppError {
  if (err instanceof AppError) return true;
  if (
    err instanceof Error &&
    err.name === "AppError" &&
    "statusCode" in err &&
    typeof (err as { statusCode?: unknown }).statusCode === "number"
  ) {
    return true;
  }
  return false;
}

export function formatSafeErrorForLog(err: unknown): string {
  if (err instanceof Error) {
    const code =
      "code" in err && typeof (err as { code?: unknown }).code === "string"
        ? ` [${(err as { code: string }).code}]`
        : "";
    const redactedMessage = err.message.replace(
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
      "[redacted-email]"
    );
    return `${err.name}${code}: ${redactedMessage}`;
  }
  return "Unknown non-Error exception";
}

export function handleApiError(err: unknown) {
  if (isAppError(err)) {
    return NextResponse.json(
      { error: err.message },
      { status: err.statusCode }
    );
  }
  if (process.env.NODE_ENV === "production") {
    console.error("[API Error]", formatSafeErrorForLog(err));
  } else {
    console.error("[API Error]", err);
  }
  return NextResponse.json(
    { error: "Terjadi kesalahan pada server" },
    { status: 500 }
  );
}
