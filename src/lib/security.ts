import { getDb } from "./db";
import { AppError } from "./errors";

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function getExpectedHost(request: Request): string | null {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) return forwardedHost.toLowerCase();
  const host = request.headers.get("host")?.trim();
  if (host) return host.toLowerCase();
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return null;
  }
}

export function verifySameOrigin(request: Request): void {
  const expectedHost = getExpectedHost(request);
  if (!expectedHost) return;

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== expectedHost) {
        throw new AppError("Permintaan ditolak (origin tidak valid)", 403);
      }
      return;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("Permintaan ditolak (origin tidak valid)", 403);
    }
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (refererHost !== expectedHost) {
        throw new AppError("Permintaan ditolak (referer tidak valid)", 403);
      }
      return;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("Permintaan ditolak (referer tidak valid)", 403);
    }
  }

  if (process.env.NODE_ENV === "production") {
    throw new AppError("Permintaan ditolak (header origin wajib ada)", 403);
  }
}

export async function enforceRateLimit(options: {
  key: string;
  maxAttempts: number;
  windowMs: number;
  message?: string;
}): Promise<void> {
  const result = await getDb().checkRateLimit(
    options.key,
    options.maxAttempts,
    options.windowMs
  );
  if (!result.allowed) {
    const minutes = Math.max(1, Math.ceil(result.retryAfterSec / 60));
    throw new AppError(
      options.message ??
        `Terlalu banyak percobaan. Coba lagi dalam ${minutes} menit.`,
      429
    );
  }
}

export async function enforceMutationRateLimit(
  request: Request,
  userId: number,
  scope: string,
  maxAttempts = 60,
  windowMs = 60_000
): Promise<void> {
  const ip = getClientIp(request);
  await enforceRateLimit({
    key: `mut:${scope}:${userId}:${ip}`,
    maxAttempts,
    windowMs,
    message: "Terlalu banyak permintaan dalam waktu singkat. Coba lagi sebentar lagi.",
  });
}
