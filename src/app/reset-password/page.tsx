import crypto from "crypto";
import { getDb } from "@/lib/db";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";
  const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS";

  let tokenStatus: "valid" | "used" | "expired" | "invalid" = "invalid";
  if (token && token.length >= 20 && token.length <= 200) {
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    tokenStatus = await getDb().getPasswordResetTokenStatus(tokenHash);
  }

  return (
    <ResetPasswordForm
      appName={appName}
      token={token}
      tokenStatus={tokenStatus}
    />
  );
}
