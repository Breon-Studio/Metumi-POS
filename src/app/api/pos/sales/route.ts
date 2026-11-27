import { z } from "zod";
import { apiUser } from "@/server/auth";
import { posSaleInput, recordPosSale } from "@/server/sales";
import { jsonError } from "@/server/http";
import { SaleError } from "@/server/sales";

/**
 * Record one sale, or a batch queued while the till was offline.
 * Batch replies per sale so one bad sale doesn't block the queue.
 */
export async function POST(req: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  try {
    const body = await req.json();
    if (Array.isArray(body?.sales)) {
      const results = [];
      for (const raw of body.sales) {
        try {
          const sale = posSaleInput.parse(raw);
          results.push({ ok: true, ...(await recordPosSale(sale, user.id)) });
        } catch (e) {
          const permanent = e instanceof SaleError || e instanceof z.ZodError;
          results.push({ id: raw?.id, ok: false, permanent, error: e instanceof Error ? e.message : String(e) });
        }
      }
      return Response.json({ results });
    }
    const sale = posSaleInput.parse(body);
    return Response.json(await recordPosSale(sale, user.id));
  } catch (e) {
    return jsonError(e);
  }
}
