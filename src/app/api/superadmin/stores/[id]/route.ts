import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handleApiError, requireSuperAdmin } from "@/lib/api-helpers";
import { enforceMutationRateLimit, verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validation";
import type { StorePlan } from "@/lib/types";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const session = await requireSuperAdmin();
    await enforceMutationRateLimit(request, session.userId, "superadmin-stores", 60, 60_000);
    const { id } = await context.params;
    const storeId = Number(id);
    if (!Number.isInteger(storeId) || storeId <= 0) {
      throw new AppError("ID warung tidak valid", 400);
    }

    const db = getDb();
    const body = await parseJsonBody(request);
    const input: {
      isActive?: boolean;
      name?: string;
      plan?: StorePlan;
      expiresAt?: string | null;
      suspendReason?: string;
    } = {};

    if (body.isActive !== undefined) {
      input.isActive = Boolean(body.isActive);
    }
    if (body.suspendReason !== undefined) {
      input.suspendReason =
        typeof body.suspendReason === "string"
          ? body.suspendReason.trim().slice(0, 200)
          : "";
    }
    if (body.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        body.name.trim().length < 2 ||
        body.name.trim().length > 80
      ) {
        throw new AppError("Nama warung harus 2–80 karakter", 400);
      }
      input.name = body.name.trim();
    }

    if (body.setLifetime === true) {
      input.plan = "lifetime";
      input.expiresAt = null;
      input.isActive = true;
      input.suspendReason = "";
    } else if (body.extendDays !== undefined) {
      const days = Number(body.extendDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        throw new AppError("Jumlah hari perpanjangan tidak valid (1–3650)", 400);
      }
      const existing = await db.getStoreById(storeId);
      if (!existing) throw new AppError("Warung tidak ditemukan", 404);
      const baseMs =
        existing.expiresAt && new Date(existing.expiresAt).getTime() > Date.now()
          ? new Date(existing.expiresAt).getTime()
          : Date.now();
      input.expiresAt = new Date(
        baseMs + days * 24 * 60 * 60 * 1000
      ).toISOString();
      input.plan = "pro";
      input.isActive = true;
      input.suspendReason = "";
    } else {
      if (
        body.plan === "trial" ||
        body.plan === "pro" ||
        body.plan === "lifetime"
      ) {
        input.plan = body.plan;
      }
      if (body.expiresAt === null) {
        input.expiresAt = null;
      } else if (typeof body.expiresAt === "string" && body.expiresAt.trim()) {
        const parsed = new Date(body.expiresAt);
        if (Number.isNaN(parsed.getTime())) {
          throw new AppError("Format tanggal masa aktif tidak valid", 400);
        }
        input.expiresAt = parsed.toISOString();
      }
    }

    const store = await db.updateStore(storeId, input);
    return NextResponse.json({ store });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    verifySameOrigin(request);
    const session = await requireSuperAdmin();
    await enforceMutationRateLimit(request, session.userId, "superadmin-stores", 60, 60_000);
    const { id } = await context.params;
    const storeId = Number(id);
    if (!Number.isInteger(storeId) || storeId <= 0) {
      throw new AppError("ID warung tidak valid", 400);
    }

    await getDb().deleteStore(storeId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
