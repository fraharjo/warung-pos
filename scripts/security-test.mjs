#!/usr/bin/env node
/**
 * Automated defensive security verification suite for Warung POS.
 * Boots an isolated production Next.js server backed by a temporary local DB
 * (never touches Neon/Postgres or .local-data) and verifies:
 *  1. Security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, no wildcard CORS)
 *  2. Unauthenticated access blocked (401) on protected routes
 *  3. Cross-origin CSRF / Origin enforcement (403)
 *  4. Role-based access control (kasir != admin != superadmin -> 403)
 *  5. Multi-tenant isolation (Store B cannot read/modify/delete Store A data)
 *  6. Server-side image upload validation (SVG rejected, fake PNG magic bytes rejected, real PNG accepted)
 *  7. Rate limiting enforced (429) on auth & password endpoints
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const PORT = 3199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ORIGIN = BASE_URL;

// Valid 1x1 transparent PNG (real PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
// Spoofed PNG header containing plain HTML/script bytes instead of PNG magic bytes
const FAKE_PNG_DATA_URL =
  "data:image/png;base64," +
  Buffer.from("<script>alert(1)</script>").toString("base64");
// SVG XSS payload
const SVG_DATA_URL =
  "data:image/svg+xml;base64," +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString(
    "base64"
  );

let passed = 0;
let failed = 0;

function pass(name, detail = "") {
  passed += 1;
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}

function fail(name, detail = "") {
  failed += 1;
  console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
}

function assert(condition, name, detail = "") {
  if (condition) pass(name, detail);
  else fail(name, detail);
}

async function api(pathname, options = {}) {
  const { method = "GET", cookie, body, origin = ORIGIN, headers = {} } = options;
  const reqHeaders = { ...headers };
  if (cookie) reqHeaders["cookie"] = cookie;
  if (origin !== null) reqHeaders["origin"] = origin;
  if (body !== undefined) reqHeaders["content-type"] = "application/json";

  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });

  const setCookie = res.headers.get("set-cookie");
  let json = null;
  try {
    json = await res.json();
  } catch {
    // non-json response
  }
  return { status: res.status, headers: res.headers, setCookie, json };
}

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return null;
  return setCookieHeader.split(";")[0];
}

async function waitForServer(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/login`);
      if (res.status === 200) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server tidak siap dalam batas waktu");
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "warung-pos-sec-"));
  const server = spawn(
    process.execPath,
    [path.join(process.cwd(), "node_modules/next/dist/bin/next"), "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: "",
        LOCAL_DATA_DIR: tmpDir,
        AUTH_SECRET: "automated-security-test-secret-key-32-chars",
        SUPERADMIN_USERNAME: "superadmin",
        SUPERADMIN_PASSWORD: "SuperStrongTestPassword!99",
        DEMO_MODE: "false",
        NEXT_PUBLIC_DEMO_MODE: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let serverLogs = "";
  server.stdout.on("data", (d) => (serverLogs += d.toString()));
  server.stderr.on("data", (d) => (serverLogs += d.toString()));

  try {
    await waitForServer();
    console.log(`\nRunning Warung POS Security Verification against ${BASE_URL}\n`);

    // 1. Security Headers & CORS
    console.log("[1] Security Headers & CORS");
    const loginPage = await fetch(`${BASE_URL}/login`);
    const csp = loginPage.headers.get("content-security-policy") || "";
    const hsts = loginPage.headers.get("strict-transport-security") || "";
    const xfo = loginPage.headers.get("x-frame-options") || "";
    const xcto = loginPage.headers.get("x-content-type-options") || "";
    const acao = loginPage.headers.get("access-control-allow-origin");
    assert(csp.includes("default-src 'self'") && csp.includes("object-src 'none'"), "CSP header aktif & strict", csp.slice(0, 60) + "...");
    assert(hsts.includes("max-age="), "HSTS header aktif");
    assert(xfo === "SAMEORIGIN", "X-Frame-Options = SAMEORIGIN");
    assert(xcto === "nosniff", "X-Content-Type-Options = nosniff");
    assert(!acao || acao !== "*", "Tidak ada wildcard Access-Control-Allow-Origin: *");

    // 2. Unauthenticated Access Blocked (401)
    console.log("\n[2] Unauthenticated Access Control (401)");
    for (const ep of [
      "/api/menus",
      "/api/orders",
      "/api/users",
      "/api/reports",
      "/api/settings",
      "/api/superadmin/stores",
    ]) {
      const r = await api(ep);
      assert(r.status === 401, `GET ${ep} tanpa login ditolak`, `HTTP ${r.status}`);
    }

    // 3. Same-Origin / CSRF Protection
    console.log("\n[3] Same-Origin / CSRF Protection (403)");
    const badOrigin = await api("/api/auth/login", {
      method: "POST",
      origin: "https://evil.example.com",
      body: { username: "admin", password: "wrong" },
    });
    assert(badOrigin.status === 403, "POST dengan Origin asing ditolak", `HTTP ${badOrigin.status}`);

    const missingOrigin = await api("/api/auth/login", {
      method: "POST",
      origin: null,
      body: { username: "admin", password: "wrong" },
    });
    assert(missingOrigin.status === 403, "POST tanpa Origin/Referer di prod ditolak", `HTTP ${missingOrigin.status}`);

    // 4. Role-Based Access Control (kasir vs admin vs superadmin)
    console.log("\n[4] Role-Based Access Control (403)");
    const kasirLogin = await api("/api/auth/login", {
      method: "POST",
      body: { username: "kasir", password: "kasir123" },
    });
    const kasirCookie = extractCookie(kasirLogin.setCookie);
    assert(kasirLogin.status === 200 && Boolean(kasirCookie), "Login akun kasir berhasil");

    for (const ep of ["/api/users", "/api/reports", "/api/superadmin/stores"]) {
      const r = await api(ep, { cookie: kasirCookie });
      assert(r.status === 403, `Kasir akses GET ${ep} ditolak`, `HTTP ${r.status}`);
    }

    const kasirMenus = await api("/api/menus", { cookie: kasirCookie });
    const hasLeakedCost = (kasirMenus.json?.menus ?? []).some(
      (m) => m.costPrice !== undefined
    );
    assert(
      kasirMenus.status === 200 && !hasLeakedCost,
      "Kasir tidak menerima data HPP (costPrice) di GET /api/menus"
    );

    const adminLogin = await api("/api/auth/login", {
      method: "POST",
      body: { username: "admin", password: "admin123" },
    });
    const adminCookie = extractCookie(adminLogin.setCookie);
    assert(adminLogin.status === 200 && Boolean(adminCookie), "Login akun admin Store #1 berhasil");

    const adminToSa = await api("/api/superadmin/stores", { cookie: adminCookie });
    assert(adminToSa.status === 403, "Admin biasa akses /api/superadmin/stores ditolak", `HTTP ${adminToSa.status}`);

    // 5. Multi-Tenant Isolation (Store B cannot access/modify Store A)
    console.log("\n[5] Multi-Tenant Isolation");
    const storeAMenus = await api("/api/menus", { cookie: adminCookie });
    const storeAMenuId = storeAMenus.json?.menus?.[0]?.id;
    assert(Boolean(storeAMenuId), "Store #1 memiliki menu", `menuId=${storeAMenuId}`);

    const regB = await api("/api/auth/register", {
      method: "POST",
      body: {
        storeName: "Warung Test B",
        ownerName: "Owner B",
        email: "ownerb@example.com",
        username: "ownerb",
        password: "password123",
        seedSampleMenus: false,
      },
    });
    const storeBCookie = extractCookie(regB.setCookie);
    assert(regB.status === 201 && Boolean(storeBCookie), "Registrasi Store B berhasil");

    const storeBMenus = await api("/api/menus", { cookie: storeBCookie });
    assert(
      storeBMenus.status === 200 &&
        Array.isArray(storeBMenus.json?.menus) &&
        !storeBMenus.json.menus.some((m) => m.id === storeAMenuId),
      "Store B tidak melihat menu milik Store #1"
    );

    const crossEdit = await api(`/api/menus/${storeAMenuId}`, {
      method: "PATCH",
      cookie: storeBCookie,
      body: { name: "Hacked Menu" },
    });
    assert(
      crossEdit.status === 404 || crossEdit.status === 403,
      "Store B tidak bisa mengubah menu milik Store #1",
      `HTTP ${crossEdit.status}`
    );

    const crossDelete = await api(`/api/menus/${storeAMenuId}`, {
      method: "DELETE",
      cookie: storeBCookie,
    });
    assert(
      crossDelete.status === 404 || crossDelete.status === 403,
      "Store B tidak bisa menghapus menu milik Store #1",
      `HTTP ${crossDelete.status}`
    );

    // 6. Server-Side Upload Validation (SVG + Magic Bytes)
    console.log("\n[6] Server-Side Upload Validation (Magic Bytes & MIME)");
    const svgUpload = await api("/api/settings", {
      method: "PATCH",
      cookie: storeBCookie,
      body: { storeLogo: SVG_DATA_URL },
    });
    assert(svgUpload.status === 400, "Upload SVG XSS payload ditolak", `HTTP ${svgUpload.status}`);

    const fakePng = await api("/api/settings", {
      method: "PATCH",
      cookie: storeBCookie,
      body: { storeLogo: FAKE_PNG_DATA_URL },
    });
    assert(fakePng.status === 400, "Upload file palsu bermasker data:image/png ditolak (magic bytes)", `HTTP ${fakePng.status}`);

    const validPng = await api("/api/settings", {
      method: "PATCH",
      cookie: storeBCookie,
      body: { storeLogo: VALID_PNG_DATA_URL },
    });
    assert(validPng.status === 200, "Upload PNG asli dengan magic bytes valid diterima", `HTTP ${validPng.status}`);

    // 7. Rate Limiting (429)
    console.log("\n[7] Rate Limiting Enforcement (429)");
    let got429 = false;
    for (let i = 0; i < 12; i++) {
      const r = await api("/api/auth/login", {
        method: "POST",
        body: { username: "nonexistent_rate_test", password: "wrong" },
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    assert(got429, "Brute-force login diblokir dengan HTTP 429");

    // Verify Super Admin password change rate limit
    const saLogin = await api("/api/auth/login", {
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.99" },
      body: { username: "superadmin", password: "SuperStrongTestPassword!99" },
    });
    const saCookie = extractCookie(saLogin.setCookie);
    assert(saLogin.status === 200 && Boolean(saCookie), "Login Super Admin berhasil");

    let gotSa429 = false;
    for (let i = 0; i < 12; i++) {
      const r = await api("/api/superadmin/password", {
        method: "PATCH",
        cookie: saCookie,
        headers: { "x-forwarded-for": "10.0.0.99" },
        body: { currentPassword: "wrong", newPassword: "newpassword123" },
      });
      if (r.status === 429) {
        gotSa429 = true;
        break;
      }
    }
    assert(gotSa429, "Rate limit PATCH /api/superadmin/password aktif (HTTP 429)");

    console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("Test runner error:", err);
    if (serverLogs) console.error("\nServer logs:\n", serverLogs);
    process.exitCode = 1;
  } finally {
    server.kill("SIGTERM");
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main();
