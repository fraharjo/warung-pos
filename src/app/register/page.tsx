import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { RegisterForm } from "@/components/RegisterForm";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const session = await getSession();
  if (session) {
    if (session.role === "superadmin") redirect("/superadmin");
    if (session.role === "admin") redirect("/admin");
    redirect("/pos");
  }

  return <RegisterForm />;
}
