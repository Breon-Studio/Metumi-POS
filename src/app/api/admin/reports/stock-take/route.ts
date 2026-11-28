import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { apiUser } from "@/server/auth";
import { takeLines } from "@/server/stock-take";
import { buildStockTakeWorkbook } from "@/server/stock-report-xlsx";
import { BRAND } from "@brand/brand";

/** GET /api/admin/reports/stock-take?id=3 → one stock take's counts and differences (.xlsx) */
export async function GET(req: Request) {
  const u = await apiUser(["admin", "manager"]);
  if (u instanceof Response) return u;
  const id = Number(new URL(req.url).searchParams.get("id"));
  const [t] = Number.isInteger(id) ? await db.select().from(s.stockTakes).where(eq(s.stockTakes.id, id)) : [];
  if (!t) return Response.json({ error: "Stock take not found" }, { status: 404 });
  const body = await buildStockTakeWorkbook(t.name, t.status, await takeLines(id));
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${BRAND.filePrefix}-stock-take-${id}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
