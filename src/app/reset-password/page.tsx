import { ResetPasswordForm } from "@/components/ResetPasswordForm";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS";
  return <ResetPasswordForm appName={appName} token={token} />;
}
