import { LoginForm } from "@/components/LoginForm";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Warung POS";
  return <LoginForm storeName={appName} />;
}
