import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateCreateUserInput } from "@/lib/validation";

export async function GET() {
  try {
    await requireAdmin();
    const users = await getDb().listUsers();
    return NextResponse.json({ users });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    await requireAdmin();
    const body = await parseJsonBody(request);
    const input = validateCreateUserInput(body);
    const user = await getDb().createUser(input);
    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
