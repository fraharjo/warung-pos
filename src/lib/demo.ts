export const PROTECTED_DEMO_USERNAMES = new Set(["admin", "kasir"]);

export const DEMO_LIMITS = {
  maxMenus: 30,
  minMenus: 3,
  maxCategories: 10,
  maxUsers: 6,
} as const;

export function isDemoMode(storeId?: number): boolean {
  const vercelEnv =
    process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_VERCEL_ENV;
  if (vercelEnv && vercelEnv !== "production") {
    return false;
  }
  const envDemo =
    process.env.DEMO_MODE === "true" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true";
  if (!envDemo) return false;
  // Di mode Multi-Tenant, hanya Warung #1 (demo publik) yang dikunci; warung yang daftar sendiri bebas dipakai.
  if (storeId !== undefined && storeId !== 1) {
    return false;
  }
  return true;
}

export function isProtectedDemoUsername(username: string): boolean {
  return PROTECTED_DEMO_USERNAMES.has(username.trim().toLowerCase());
}
