import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SuperAdminClient } from "@/components/SuperAdminClient";

export const dynamic = "force-dynamic";

export default async function SuperAdminPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  if (session.role !== "superadmin") {
    redirect(session.role === "admin" ? "/admin" : "/pos");
  }

  const db = getDb();
  const [stores, platformSettings] = await Promise.all([
    db.listStores(),
    db.getPlatformSettings(),
  ]);

  return (
    <SuperAdminClient
      user={session}
      initialStores={stores}
      initialSupportWa={platformSettings.supportWa}
    />
  );
}
