import crypto from "crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError } from "@/lib/api-helpers";
import {
  getAppBaseUrl,
  isMailerConfigured,
  sendEmail,
  SMTP_NOT_CONFIGURED_MESSAGE,
} from "@/lib/mailer";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";

const WINDOW_15_MIN = 15 * 60 * 1000;
const COOLDOWN_2_MIN = 2 * 60 * 1000;
const TOKEN_TTL_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);

    if (!isMailerConfigured()) {
      throw new AppError(SMTP_NOT_CONFIGURED_MESSAGE, 503);
    }

    const ip = getClientIp(request);
    await enforceRateLimit({
      key: `forgot:ip:${ip}`,
      maxAttempts: 3,
      windowMs: WINDOW_15_MIN,
      message:
        "Terlalu banyak permintaan reset password. Coba lagi dalam 15 menit.",
    });

    const body = await parseJsonBody(request);
    const identifier =
      typeof body.identifier === "string" ? body.identifier.trim() : "";
    if (!identifier || identifier.length < 3 || identifier.length > 120) {
      throw new AppError("Masukkan email atau username yang terdaftar", 400);
    }

    await enforceRateLimit({
      key: `forgot:id_cooldown:${identifier.toLowerCase()}`,
      maxAttempts: 1,
      windowMs: COOLDOWN_2_MIN,
      message:
        "Link reset baru saja dikirim. Cek inbox/Spam Anda atau tunggu 2 menit untuk kirim ulang.",
    });

    const db = getDb();
    const user = await db.findUserByUsername(identifier);
    if (user && user.isActive !== false && user.email) {
      await enforceRateLimit({
        key: `forgot:uid_cooldown:${user.id}`,
        maxAttempts: 1,
        windowMs: COOLDOWN_2_MIN,
        message:
          "Link reset untuk akun ini baru saja dikirim. Tunggu 2 menit sebelum meminta link baru.",
      });
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto
        .createHash("sha256")
        .update(rawToken)
        .digest("hex");
      const expiresAtIso = new Date(Date.now() + TOKEN_TTL_MS).toISOString();

      await db.createPasswordResetToken(user.id, tokenHash, expiresAtIso);

      const baseUrl = getAppBaseUrl(request);
      const resetLink = `${baseUrl}/reset-password?token=${rawToken}`;
      const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS";

      await sendEmail({
        to: user.email,
        subject: `Reset Password — ${appName}`,
        text: `Halo ${user.name},\n\nKami menerima permintaan reset password untuk akun @${user.username}.\nBuka link berikut untuk membuat password baru (berlaku 15 menit):\n\n${resetLink}\n\nJika Anda tidak merasa meminta reset password, abaikan email ini.`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #0f172a;">
            <h2 style="margin: 0 0 12px; font-size: 20px;">Reset Password — ${appName}</h2>
            <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6; color: #334155;">
              Halo <strong>${user.name}</strong>, kami menerima permintaan reset password untuk akun <code>@${user.username}</code>.
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #334155;">
              Klik tombol di bawah untuk membuat password baru. Link ini hanya berlaku selama <strong>15 menit</strong> dan hanya bisa dipakai 1 kali.
            </p>
            <a href="${resetLink}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 20px; border-radius: 8px;">
              Buat Password Baru
            </a>
            <p style="margin: 20px 0 0; font-size: 12px; color: #64748b; word-break: break-all;">
              Atau buka link ini di tab baru: <a href="${resetLink}" target="_blank" rel="noopener noreferrer" style="color: #1d4ed8;">${resetLink}</a>
            </p>
            <p style="margin: 16px 0 0; font-size: 12px; color: #94a3b8;">
              Jika Anda tidak merasa meminta reset password, abaikan saja email ini.
            </p>
          </div>
        `,
      });
    }

    return NextResponse.json({
      ok: true,
      message:
        "Jika akun & email terdaftar, link reset password sudah dikirim. Cek kotak masuk atau folder Spam Anda.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
