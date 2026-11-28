import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { apiUser } from "@/server/auth";
import { signSaleWithin } from "@/server/etims";

/** The till asks for a sale's KRA signature (e.g. a sale made offline, now synced) to reprint its receipt. */
export async function GET(_req: Request, ctx: RouteContext<"/api/pos/sales/[id]/etims">) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "bad id" }, { status: 400 });
  const [sale] = await db.select({ status: s.sales.etimsStatus, data: s.sales.etimsData }).from(s.sales).where(eq(s.sales.id, id));
  if (!sale) return Response.json({ status: "missing" }, { status: 404 });
  if (sale.status === "signed") return Response.json({ status: "signed", data: sale.data });
  return Response.json(await signSaleWithin(id, 6000));
}
