export const PROTECTED_DEMO_USERNAMES = new Set(["admin", "kasir"]);

export const DEMO_LIMITS = {
  maxMenus: 30,
  minMenus: 3,
  maxCategories: 10,
  maxUsers: 6,
} as const;

export function isDemoMode(): boolean {
  const vercelEnv =
    process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_VERCEL_ENV;
  if (vercelEnv && vercelEnv !== "production") {
    return false;
  }
  return (
    process.env.DEMO_MODE === "true" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true"
  );
}

export function isProtectedDemoUsername(username: string): boolean {
  return PROTECTED_DEMO_USERNAMES.has(username.trim().toLowerCase());
}
