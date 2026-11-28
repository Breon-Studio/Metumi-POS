import { apiUser } from "@/server/auth";
import { getDailyReport } from "@/server/daily-report";
import { buildDailyReportWorkbook } from "@/server/daily-report-xlsx";
import { todayInNairobi } from "@/lib/dates";
import { BRAND } from "@brand/brand";

/** GET /api/admin/reports/daily?date=YYYY-MM-DD → styled .xlsx */
export async function GET(req: Request) {
  const u = await apiUser(["admin", "manager"]);
  if (u instanceof Response) return u;
  const date = new URL(req.url).searchParams.get("date") || todayInNairobi();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  const report = await getDailyReport(date);
  const body = await buildDailyReportWorkbook(report);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${BRAND.filePrefix}-daily-sales-${date}.xlsx"`,
      "Cache-Control": "no-store",
      "X-Report-Fingerprint": report.ledger.fingerprint,
    },
  });
}
