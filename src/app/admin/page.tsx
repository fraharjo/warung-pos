import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getDb, getDbMode } from "@/lib/db";
import { getTodayWIB } from "@/lib/format";
import { AdminClient } from "@/components/admin/AdminClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  if (session.role !== "admin" && session.role !== "superadmin") {
    redirect("/pos");
  }

  const db = getDb();
  const storeId = session.storeId;
  const today = getTodayWIB();

  const [
    report,
    menus,
    stockLogs,
    orders,
    users,
    settings,
    categories,
    shifts,
    store,
    platformSettings,
  ] = await Promise.all([
    db.getSalesReport(storeId, today, today),
    db.listMenus(storeId, true, true),
    db.listStockLogs(storeId, 200),
    db.listOrders(storeId, { dateFrom: today, dateTo: today }),
    db.listUsers(storeId),
    db.getSettings(storeId),
    db.listCategories(storeId),
    db.listShifts(storeId, 50),
    db.getStoreById(storeId),
    db.getPlatformSettings(),
  ]);

  return (
    <AdminClient
      user={session}
      dbMode={getDbMode()}
      storePlan={store?.plan ?? "lifetime"}
      storeExpiresAt={store?.expiresAt ?? null}
      supportWa={platformSettings.supportWa}
      initialReport={report}
      initialMenus={menus}
      initialCategories={categories}
      initialStockLogs={stockLogs}
      initialOrders={orders}
      initialUsers={users}
      initialSettings={settings}
      initialShifts={shifts}
    />
  );
}
