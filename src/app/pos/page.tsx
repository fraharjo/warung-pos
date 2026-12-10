import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getTodayWIB } from "@/lib/format";
import { PosClient } from "@/components/PosClient";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const db = getDb();
  const storeId = session.storeId;
  const today = getTodayWIB();
  const [menus, todayOrders, settings, categories] = await Promise.all([
    db.listMenus(storeId, false),
    db.listOrders(storeId, { dateFrom: today, dateTo: today }),
    db.getSettings(storeId),
    db.listCategories(storeId),
  ]);
  const [activeShift, lastClosedShift] =
    settings.enableShift !== false
      ? await Promise.all([
          db.getActiveShift(storeId),
          db.getLastClosedShift(storeId),
        ])
      : [null, null];

  const safeMenus = menus.map((m) => ({
    ...m,
    costPrice: undefined,
    variants: m.variants?.map((v) => ({ name: v.name, price: v.price })),
  }));
  const safeOrders = todayOrders.map((o) => ({
    ...o,
    items: o.items.map((it) => ({ ...it, costPrice: undefined })),
  }));

  return (
    <PosClient
      user={session}
      initialMenus={safeMenus}
      initialOrders={safeOrders}
      initialCategories={categories}
      initialActiveShift={activeShift}
      initialLastClosedShift={lastClosedShift}
      settings={settings}
    />
  );
}
