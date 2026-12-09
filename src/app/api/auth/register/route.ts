import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError } from "@/lib/api-helpers";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateRegisterStoreInput } from "@/lib/validation";

const WINDOW_15_MIN = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);

    const ip = getClientIp(request);
    await enforceRateLimit({
      key: `register:ip:${ip}`,
      maxAttempts: 5,
      windowMs: WINDOW_15_MIN,
      message:
        "Terlalu banyak pendaftaran dari perangkat ini. Coba lagi dalam 15 menit.",
    });

    const body = await parseJsonBody(request);
    const input = validateRegisterStoreInput(body);

    const { store, user } = await getDb().registerStore(input);

    const sessionUser = {
      userId: user.id,
      storeId: user.storeId,
      username: user.username,
      email: user.email || undefined,
      name: user.name,
      role: user.role,
    };

    await setSessionCookie(sessionUser);

    return NextResponse.json({ store, user: sessionUser }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
