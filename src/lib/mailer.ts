import nodemailer from "nodemailer";
import { AppError } from "./errors";

export interface EmailAttachment {
  filename: string;
  content: string | Buffer;
  contentType?: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

export function isMailerConfigured(): boolean {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  return Boolean(user && pass);
}

export const SMTP_NOT_CONFIGURED_MESSAGE =
  "Pengiriman email belum dikonfigurasi. Atur SMTP_USER (alamat Gmail), SMTP_PASS (16 digit App Password Google), dan SMTP_FROM di environment server.";

export function getAppBaseUrl(request: Request): string {
  const envUrl =
    process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }
  const origin = request.headers.get("origin");
  if (origin) {
    return origin.replace(/\/+$/, "");
  }
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "localhost:3000";
  return `${proto}://${host}`;
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  if (!isMailerConfigured()) {
    throw new AppError(SMTP_NOT_CONFIGURED_MESSAGE, 503);
  }

  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!.trim();
  const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || "465");
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === "true"
    : port === 465;
  const from =
    process.env.SMTP_FROM?.trim() ||
    `${process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS"} <${user}>`;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  try {
    await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      attachments: input.attachments,
    });
  } catch (err) {
    const code =
      err instanceof Error &&
      "code" in err &&
      typeof (err as { code?: unknown }).code === "string"
        ? ` [${(err as { code: string }).code}]`
        : "";
    const msg =
      err instanceof Error
        ? err.message.replace(
            /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
            "[redacted-email]"
          )
        : "Unknown SMTP error";
    console.error(`[Mailer Error]${code} ${msg}`);
    throw new AppError(
      "Gagal mengirim email melalui SMTP. Periksa kembali SMTP_USER dan App Password (SMTP_PASS) Anda.",
      502
    );
  }
}
