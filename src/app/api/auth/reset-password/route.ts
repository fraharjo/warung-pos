import crypto from "crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError } from "@/lib/api-helpers";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

const WINDOW_15_MIN = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);

    const ip = getClientIp(request);
    await enforceRateLimit({
      key: `reset:ip:${ip}`,
      maxAttempts: 10,
      windowMs: WINDOW_15_MIN,
      message: "Terlalu banyak percobaan reset password. Coba lagi nanti.",
    });

    const body = await parseJsonBody(request);
    const token = typeof body.token === "string" ? body.token.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!token || token.length < 20 || token.length > 200) {
      throw new AppError("Token reset password tidak valid", 400);
    }
    if (!password || password.length < 4 || password.length > 128) {
      throw new AppError("Password baru harus 4–128 karakter", 400);
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    await getDb().consumePasswordResetToken(tokenHash, password);

    return NextResponse.json({
      ok: true,
      message: "Password berhasil diperbarui. Silakan login dengan password baru.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
