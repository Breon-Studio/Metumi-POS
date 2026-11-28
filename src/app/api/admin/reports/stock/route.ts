import { apiUser } from "@/server/auth";
import { getStockReport } from "@/server/stock-report";
import { buildStockReportWorkbook } from "@/server/stock-report-xlsx";
import { todayInNairobi } from "@/lib/dates";
import { BRAND } from "@brand/brand";

export const maxDuration = 120;

/** GET /api/admin/reports/stock?month=2026-11 → monthly stock report (.xlsx) */
export async function GET(req: Request) {
  const u = await apiUser(["admin", "manager"]);
  if (u instanceof Response) return u;
  const today = todayInNairobi();
  const month = new URL(req.url).searchParams.get("month") || today.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month) || month > today.slice(0, 7)) return Response.json({ error: "Choose a month up to this one (YYYY-MM)" }, { status: 400 });
  const report = await getStockReport(month, today);
  const body = await buildStockReportWorkbook(report);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${BRAND.filePrefix}-stock-report-${month}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
