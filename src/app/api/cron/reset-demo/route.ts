import crypto from "crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { handleApiError } from "@/lib/api-helpers";

function isValidCronAuth(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleReset(request: Request) {
  try {
    if (!isDemoMode(1)) {
      return NextResponse.json(
        { error: "Reset demo hanya diizinkan saat Mode Demo aktif" },
        { status: 403 }
      );
    }
    if (!process.env.CRON_SECRET?.trim()) {
      return NextResponse.json(
        { error: "CRON_SECRET belum dikonfigurasi" },
        { status: 500 }
      );
    }
    if (!isValidCronAuth(request)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await getDb().resetDemoData();
    return NextResponse.json({
      ok: true,
      message: "Data demo berhasil di-reset",
      resetAt: new Date().toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(request: Request) {
  return handleReset(request);
}

export async function POST(request: Request) {
  return handleReset(request);
}
