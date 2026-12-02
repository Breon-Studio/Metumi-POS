import { z } from "zod";
import { after } from "next/server";
import { apiUser } from "@/server/auth";
import { posSaleInput, recordPosSale } from "@/server/sales";
import { jsonError } from "@/server/http";
import { SaleError } from "@/server/sales";
import { retryPending, signSaleWithin } from "@/server/etims";
import { currentLicence } from "@/server/licence";
import { soldAfterLock } from "@/lib/licence";

const LAPSED = "Subscription lapsed: this sale stays on the till until it is renewed";

/**
 * Record one sale, or a batch queued while the till was offline.
 * Batch replies per sale so one bad sale doesn't block the queue.
 * Each sale is then signed with KRA eTIMS; the signature comes back for the receipt.
 */
export async function POST(req: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  try {
    const licence = currentLicence();
    const body = await req.json();
    if (Array.isArray(body?.sales)) {
      const results = [];
      for (const raw of body.sales) {
        try {
          const sale = posSaleInput.parse(raw);
          // not permanent: the till keeps it queued and it syncs once the subscription is renewed
          if (soldAfterLock(licence, sale.soldAt)) {
            results.push({ id: sale.id, ok: false, permanent: false, error: LAPSED });
            continue;
          }
          const r = await recordPosSale(sale, user.id);
          results.push({ ok: true, ...r, etims: await signSaleWithin(r.id, 4000) });
        } catch (e) {
          const permanent = e instanceof SaleError || e instanceof z.ZodError;
          results.push({ id: raw?.id, ok: false, permanent, error: e instanceof Error ? e.message : String(e) });
        }
      }
      after(() => retryPending());
      return Response.json({ results });
    }
    const sale = posSaleInput.parse(body);
    if (soldAfterLock(licence, sale.soldAt)) return Response.json({ error: "Subscription lapsed: renew it to take new sales", licence }, { status: 402 });
    const r = await recordPosSale(sale, user.id);
    const etims = await signSaleWithin(r.id);
    // any earlier sale that couldn't be signed gets another try once this response is sent
    after(() => retryPending());
    return Response.json({ ...r, etims });
  } catch (e) {
    return jsonError(e);
  }
}
