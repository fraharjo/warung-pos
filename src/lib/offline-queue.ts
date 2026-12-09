import type { CreateOrderInput } from "./types";

export interface OfflineQueuedOrder {
  localId: string;
  storeId?: number;
  tempOrderNumber: string;
  createdAt: string;
  payload: CreateOrderInput;
}

const DB_NAME = "warung_pos_offline_v1";
const STORE_ORDERS = "pending_orders";
const FALLBACK_KEY = "warung_pos_offline_orders_v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ORDERS)) {
        db.createObjectStore(STORE_ORDERS, { keyPath: "localId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IDB open failed"));
  });
}

function readFallback(): OfflineQueuedOrder[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallback(items: OfflineQueuedOrder[]): void {
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export async function listOfflineOrders(
  storeId?: number
): Promise<OfflineQueuedOrder[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ORDERS, "readonly");
      const store = tx.objectStore(STORE_ORDERS);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as OfflineQueuedOrder[]) ?? [];
        const rows =
          storeId !== undefined
            ? all.filter((o) => (o.storeId ?? 1) === storeId)
            : all;
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    const all = readFallback();
    return storeId !== undefined
      ? all.filter((o) => (o.storeId ?? 1) === storeId)
      : all;
  }
}

export async function enqueueOfflineOrder(
  payload: CreateOrderInput,
  storeId?: number
): Promise<OfflineQueuedOrder> {
  const now = new Date().toISOString();
  const suffix = String(Date.now()).slice(-4);
  const item: OfflineQueuedOrder = {
    localId: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    storeId: storeId ?? 1,
    tempOrderNumber: `OFFLINE-${suffix}`,
    createdAt: now,
    payload,
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ORDERS, "readwrite");
      tx.objectStore(STORE_ORDERS).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const cur = readFallback();
    cur.push(item);
    writeFallback(cur);
  }
  return item;
}

export async function removeOfflineOrder(localId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ORDERS, "readwrite");
      tx.objectStore(STORE_ORDERS).delete(localId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const cur = readFallback().filter((o) => o.localId !== localId);
    writeFallback(cur);
  }
}
