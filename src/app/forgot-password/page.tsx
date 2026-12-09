import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS";
  return <ForgotPasswordForm appName={appName} />;
}
