import { NextResponse } from "next/server";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError } from "@/lib/api-helpers";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateLoginInput } from "@/lib/validation";

const WINDOW_15_MIN = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);

    const ip = getClientIp(request);
    await enforceRateLimit({
      key: `login:ip:${ip}`,
      maxAttempts: 20,
      windowMs: WINDOW_15_MIN,
      message: "Terlalu banyak percobaan login dari perangkat ini. Coba lagi nanti.",
    });

    const body = await parseJsonBody(request);
    const { username, password } = validateLoginInput(body);

    await enforceRateLimit({
      key: `login:ip_user:${ip}:${username.toLowerCase()}`,
      maxAttempts: 5,
      windowMs: WINDOW_15_MIN,
      message: "Terlalu banyak percobaan login untuk akun ini. Coba lagi dalam 15 menit.",
    });

    const db = getDb();
    const user = await db.findUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new AppError("Username / email atau password salah", 401);
    }
    if (user.isActive === false) {
      throw new AppError("Akun ini sedang dinonaktifkan oleh Admin", 403);
    }
    if (user.role !== "superadmin") {
      const [store, platformSettings] = await Promise.all([
        db.getStoreById(user.storeId),
        db.getPlatformSettings(),
      ]);
      const waContact = platformSettings.supportWa?.trim();
      const contactHint = waContact
        ? ` Hubungi CS/WA: ${waContact}.`
        : " Hubungi pengelola platform.";
      if (!store || store.isActive === false) {
        const reason = store?.suspendReason?.trim();
        throw new AppError(
          reason
            ? `Warung dinonaktifkan (${reason}).${contactHint}`
            : `Warung ini sedang dinonaktifkan.${contactHint}`,
          403
        );
      }
      if (store.expiresAt && new Date(store.expiresAt).getTime() < Date.now()) {
        throw new AppError(
          `Masa aktif langganan warung telah berakhir.${contactHint}`,
          403
        );
      }
    }

    const sessionUser = {
      userId: user.id,
      storeId: user.storeId,
      username: user.username,
      email: user.email || undefined,
      name: user.name,
      role: user.role,
    };

    await setSessionCookie(sessionUser);

    return NextResponse.json({ user: sessionUser });
  } catch (err) {
    return handleApiError(err);
  }
}
