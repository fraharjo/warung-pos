import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { DEMO_LIMITS, isDemoMode } from "@/lib/demo";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCreateUserInput } from "@/lib/validation";

export async function GET() {
  try {
    const admin = await requireAdmin();
    const users = await getDb().listUsers(admin.storeId);
    return NextResponse.json({ users });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationRateLimit(request, admin.userId, "users", 30, 60_000);
    const db = getDb();
    if (isDemoMode(admin.storeId)) {
      const existing = await db.listUsers(admin.storeId);
      if (existing.length >= DEMO_LIMITS.maxUsers) {
        throw new AppError(
          `Mode Demo: maksimal ${DEMO_LIMITS.maxUsers} akun pengguna.`,
          403
        );
      }
    }
    const body = await parseJsonBody(request);
    const input = validateCreateUserInput(body);
    const user = await db.createUser(admin.storeId, input);
    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
