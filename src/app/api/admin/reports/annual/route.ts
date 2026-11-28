import { apiUser } from "@/server/auth";
import { getAnnualReport } from "@/server/annual-report";
import { buildAnnualReportWorkbook } from "@/server/annual-report-xlsx";
import { todayInNairobi } from "@/lib/dates";
import { BRAND } from "@brand/brand";

export const maxDuration = 300;

/** GET /api/admin/reports/annual?year=2026 → audit workbook (.xlsx) */
export async function GET(req: Request) {
  const u = await apiUser(["admin", "manager"]);
  if (u instanceof Response) return u;
  const today = todayInNairobi();
  const year = Number(new URL(req.url).searchParams.get("year") || today.slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || String(year) > today.slice(0, 4)) return Response.json({ error: "Choose a year up to this one" }, { status: 400 });
  const report = await getAnnualReport(year, today);
  const body = await buildAnnualReportWorkbook(report);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${BRAND.filePrefix}-annual-sales-VAT-${year}${report.partial ? "-to-" + report.to : ""}.xlsx"`,
      "Cache-Control": "no-store",
      "X-Report-Fingerprint": report.ledger.fingerprint,
    },
  });
}
