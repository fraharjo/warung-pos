import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { CATEGORY_LABELS, formatRupiah, getTodayWIB } from "@/lib/format";
import { handleApiError, requireAdmin } from "@/lib/api-helpers";
import {
  isMailerConfigured,
  sendEmail,
  SMTP_NOT_CONFIGURED_MESSAGE,
} from "@/lib/mailer";
import { enforceRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateDateParam } from "@/lib/validation";

const WINDOW_15_MIN = 15 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const admin = await requireAdmin();

    if (!isMailerConfigured()) {
      throw new AppError(SMTP_NOT_CONFIGURED_MESSAGE, 503);
    }

    await enforceRateLimit({
      key: `report:email:${getClientIp(request)}:${admin.userId}`,
      maxAttempts: 10,
      windowMs: WINDOW_15_MIN,
      message:
        "Terlalu banyak pengiriman laporan dalam waktu singkat. Coba lagi nanti.",
    });

    const body = await parseJsonBody(request);
    const today = getTodayWIB();
    const dateFrom = validateDateParam(
      typeof body.dateFrom === "string" ? body.dateFrom : null,
      today
    );
    const dateTo = validateDateParam(
      typeof body.dateTo === "string" ? body.dateTo : null,
      today
    );
    if (dateTo < dateFrom) {
      throw new AppError(
        "Tanggal akhir tidak boleh lebih awal dari tanggal mulai",
        400
      );
    }

    const db = getDb();
    const requestedEmail =
      typeof body.toEmail === "string" ? body.toEmail.trim().toLowerCase() : "";
    const dbUser = await db.findUserById(admin.userId);
    const targetEmail = requestedEmail || (dbUser?.email ?? "").trim().toLowerCase();

    if (!targetEmail) {
      throw new AppError(
        "Email tujuan belum diatur. Simpan email akun Anda di Pengaturan → Pengguna atau ketik alamat email tujuan.",
        400
      );
    }
    if (!EMAIL_RE.test(targetEmail) || targetEmail.length > 120) {
      throw new AppError("Format email tujuan tidak valid", 400);
    }

    const [report, settings, categories] = await Promise.all([
      db.getSalesReport(admin.storeId, dateFrom, dateTo),
      db.getSettings(admin.storeId),
      db.listCategories(admin.storeId),
    ]);

    const catMap = Object.fromEntries(categories.map((c) => [c.slug, c.name]));
    const getCatLabel = (slug: string) =>
      catMap[slug] || CATEGORY_LABELS[slug] || slug;

    const periodLabel =
      dateFrom === dateTo ? dateFrom : `${dateFrom} s/d ${dateTo}`;

    // Build CSV attachment (UTF-8 BOM)
    const rows: Array<Array<string | number>> = [
      ["Laporan Penjualan", settings.storeName],
      ["Periode", periodLabel],
      ["Total Omzet Kotor", report.totalRevenue],
      ["Omzet Bersih", report.netRevenue],
      ["Total Modal (HPP)", report.totalCost ?? 0],
      ["Estimasi Laba Kotor", report.grossProfit ?? report.netRevenue],
      ["Total Transaksi Selesai", report.totalOrders],
      ["Transaksi Dibatalkan", report.cancelledOrders],
      ["Rata-rata per Transaksi", report.averageOrderValue],
      ["Tunai", report.cashRevenue],
      ["QRIS", report.qrisRevenue],
      ["Ojol / Platform", report.platformRevenue],
      [],
      ["PENJUALAN PER MENU"],
      ["Menu", "Kategori", "Terjual", "Total Penjualan", "Total Modal (HPP)", "Laba Kotor"],
    ];
    for (const m of report.menuSales) {
      rows.push([
        m.menuName,
        getCatLabel(m.category),
        m.quantitySold,
        m.totalRevenue,
        m.totalCost ?? 0,
        m.grossProfit ?? m.totalRevenue,
      ]);
    }
    const csvContent =
      "\uFEFF" +
      rows.map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");

    const topMenus = report.menuSales
      .filter((m) => m.quantitySold > 0)
      .slice(0, 10);
    const topMenusHtml =
      topMenus.length > 0
        ? topMenus
            .map(
              (m) => `
              <tr>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(m.menuName)}</td>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${m.quantitySold}</td>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-weight: 600;">${escapeHtml(formatRupiah(m.totalRevenue))}</td>
              </tr>`
            )
            .join("")
        : `<tr><td colspan="3" style="padding: 12px; text-align: center; color: #64748b;">Belum ada penjualan pada periode ini.</td></tr>`;

    await sendEmail({
      to: targetEmail,
      subject: `Laporan Penjualan ${settings.storeName} (${periodLabel})`,
      text: `Laporan Penjualan ${settings.storeName}\nPeriode: ${periodLabel}\n\nTotal Omzet: ${formatRupiah(report.totalRevenue)}\nOmzet Bersih: ${formatRupiah(report.netRevenue)}\nTransaksi Selesai: ${report.totalOrders} (Batal: ${report.cancelledOrders})\nTunai: ${formatRupiah(report.cashRevenue)} | QRIS: ${formatRupiah(report.qrisRevenue)} | Ojol: ${formatRupiah(report.platformRevenue)}\n\nRincian lengkap terlampir dalam file CSV.`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #0f172a;">
          <h2 style="margin: 0 0 4px; font-size: 20px;">Laporan Penjualan — ${escapeHtml(settings.storeName)}</h2>
          <p style="margin: 0 0 20px; font-size: 13px; color: #64748b;">Periode: <strong>${escapeHtml(periodLabel)}</strong></p>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
            <tr>
              <td style="padding: 12px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #475569;">Total Omzet Kotor</td>
              <td style="padding: 12px 14px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-size: 16px; font-weight: 700;">${escapeHtml(formatRupiah(report.totalRevenue))}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #475569;">Omzet Bersih (setelah komisi)</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-weight: 600;">${escapeHtml(formatRupiah(report.netRevenue))}</td>
            </tr>
            ${
              (report.totalCost ?? 0) > 0
                ? `<tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #475569;">Total Modal (HPP)</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${escapeHtml(formatRupiah(report.totalCost ?? 0))}</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; font-weight: 600; color: #065f46;">Estimasi Laba Kotor${report.grossMarginPct !== null && report.grossMarginPct !== undefined ? ` (${report.grossMarginPct}%)` : ""}</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-weight: 700; color: #065f46;">${escapeHtml(formatRupiah(report.grossProfit ?? 0))}</td>
            </tr>`
                : ""
            }
            <tr>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #475569;">Transaksi Selesai / Batal</td>
              <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${report.totalOrders} selesai · ${report.cancelledOrders} batal</td>
            </tr>
            <tr>
              <td style="padding: 10px 14px; font-size: 13px; color: #475569;">Rincian Pembayaran</td>
              <td style="padding: 10px 14px; text-align: right; font-size: 12px; font-family: monospace;">
                Tunai ${escapeHtml(formatRupiah(report.cashRevenue))} · QRIS ${escapeHtml(formatRupiah(report.qrisRevenue))}${report.platformRevenue > 0 ? ` · Ojol ${escapeHtml(formatRupiah(report.platformRevenue))}` : ""}
              </td>
            </tr>
          </table>

          <h3 style="margin: 0 0 8px; font-size: 14px; color: #334155;">Menu Terlaris (Top 10)</h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px; border: 1px solid #e2e8f0;">
            <thead>
              <tr style="background: #f1f5f9; text-align: left; font-size: 11px; text-transform: uppercase; color: #64748b;">
                <th style="padding: 8px 10px;">Menu</th>
                <th style="padding: 8px 10px; text-align: right;">Qty</th>
                <th style="padding: 8px 10px; text-align: right;">Omzet</th>
              </tr>
            </thead>
            <tbody>${topMenusHtml}</tbody>
          </table>

          <p style="margin: 20px 0 0; font-size: 12px; color: #64748b;">
            File CSV rincian lengkap terlampir pada email ini.
          </p>
        </div>
      `,
      attachments: [
        {
          filename: `laporan-penjualan-${dateFrom}_${dateTo}.csv`,
          content: csvContent,
          contentType: "text/csv; charset=utf-8",
        },
      ],
    });

    return NextResponse.json({
      ok: true,
      message: `Laporan berhasil dikirim ke ${targetEmail}`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
