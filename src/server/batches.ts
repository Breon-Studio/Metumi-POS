import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { todayInNairobi } from "@/lib/dates";

export type BatchRow = {
  id: number;
  skuId: number;
  productId: number;
  item: string;
  skuCode: string;
  category: string | null;
  batchNo: string | null;
  expiresOn: string | null;
  source: string;
  receivedAt: Date;
  supplier: string | null;
  receiptId: number | null;
  qtyIn: number;
  sold: number;
  writtenOff: number;
  otherOut: number;
  qtyLeft: number;
  unitCost: number | null;
  value: number;
  /** days until expiry (negative = expired) */
  daysLeft: number | null;
  /** units of this SKU sold per day over the last 60 days */
  ratePerDay: number;
  /** how many of what's left won't sell before it expires at the current rate */
  atRisk: number;
};

export const expiryState = (days: number | null) =>
  days == null ? "none" : days < 0 ? "expired" : days <= 30 ? "30" : days <= 90 ? "90" : days <= 180 ? "180" : "ok";

export async function listBatches(o: { skuId?: number; batchId?: number; onlyLeft?: boolean } = {}): Promise<BatchRow[]> {
  const today = todayInNairobi();
  const rows = (
    await db.execute(sql`
      with since as (select greatest(1, least(60, extract(epoch from now() - min(created_at)) / 86400)) d from stock_movements),
      rate as (
        -- units sold per day over the last 60 days (or since records began, if that's sooner)
        select m.sku_id, (-sum(m.qty_delta))::float / (select d from since) per_day from stock_movements m
        where m.reason in ('sale','web_order') and m.created_at > now() - interval '60 days' group by m.sku_id
      ), mv as (
        select batch_id,
               coalesce(-sum(qty_delta) filter (where reason in ('sale','web_order')), 0)
                 - coalesce(sum(qty_delta) filter (where reason in ('sale_void','web_order_cancel')), 0) sold,
               coalesce(-sum(qty_delta) filter (where reason in ('damage','expired')), 0) written_off
        from batch_movements group by batch_id
      )
      select b.id, b.sku_id, k.product_id, p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, k.code sku_code, c.name category,
             b.batch_no, b.expires_on::text expires_on, b.source, b.received_at, sup.name supplier, b.receipt_id,
             b.qty_in::float qty_in, coalesce(mv.sold, 0)::float sold, coalesce(mv.written_off, 0)::float written_off, b.qty_left::float qty_left,
             coalesce(b.unit_cost, k.cost) unit_cost, coalesce(rate.per_day, 0)::float rate,
             case when b.expires_on is null then null else (b.expires_on - ${today}::date) end days_left
      from stock_batches b
      join skus k on k.id = b.sku_id join products p on p.id = k.product_id
      left join product_bases pb on pb.id = k.base_id left join categories c on c.id = p.category_id
      left join goods_receipts gr on gr.id = b.receipt_id left join suppliers sup on sup.id = gr.supplier_id
      left join mv on mv.batch_id = b.id left join rate on rate.sku_id = b.sku_id
      where true
        ${o.skuId ? sql`and b.sku_id = ${o.skuId}` : sql``}
        ${o.batchId ? sql`and b.id = ${o.batchId}` : sql``}
        ${o.onlyLeft ? sql`and b.qty_left > 0` : sql``}
      order by b.expires_on asc nulls last, b.received_at asc`)
  ).rows as Record<string, unknown>[];

  // at-risk: walk each SKU's batches in FEFO order; sales reach later batches only after earlier ones are gone
  const out: BatchRow[] = [];
  const usedDays = new Map<number, number>();
  for (const r of rows) {
    const skuId = Number(r.sku_id);
    const left = Number(r.qty_left);
    const rate = Number(r.rate);
    const days = r.days_left == null ? null : Number(r.days_left);
    let atRisk = 0;
    if (left > 0 && days != null) {
      const before = usedDays.get(skuId) ?? 0; // days of selling taken by earlier-expiring batches
      const sellable = Math.max(0, days - before) * rate;
      atRisk = Math.max(0, Math.round((left - sellable) * 100) / 100);
      usedDays.set(skuId, before + (rate ? left / rate : Infinity));
    }
    const qtyIn = Number(r.qty_in);
    const sold = Number(r.sold);
    const writtenOff = Number(r.written_off);
    const unitCost = r.unit_cost == null ? null : Number(r.unit_cost);
    out.push({
      id: Number(r.id),
      skuId,
      productId: Number(r.product_id),
      item: String(r.item),
      skuCode: String(r.sku_code),
      category: (r.category as string) ?? null,
      batchNo: (r.batch_no as string) ?? null,
      expiresOn: (r.expires_on as string) ?? null,
      source: String(r.source),
      receivedAt: new Date(r.received_at as string),
      supplier: (r.supplier as string) ?? null,
      receiptId: r.receipt_id == null ? null : Number(r.receipt_id),
      qtyIn,
      sold,
      writtenOff,
      otherOut: Math.round((qtyIn - sold - writtenOff - left) * 10000) / 10000,
      qtyLeft: left,
      unitCost,
      value: Math.round(left * (unitCost ?? 0)),
      daysLeft: days,
      ratePerDay: rate,
      atRisk,
    });
  }
  return out;
}

/** Stock on hand that isn't in any batch (sold or counted before batches were tracked). */
export async function untrackedStock() {
  return (
    await db.execute(sql`
      select l.sku_id, (l.qty - coalesce(b.q, 0))::float qty, k.cost
      from stock_levels l join skus k on k.id = l.sku_id
      left join (select sku_id, location_id, sum(qty_left) q from stock_batches group by 1, 2) b on b.sku_id = l.sku_id and b.location_id = l.location_id
      where l.qty - coalesce(b.q, 0) > 0`)
  ).rows as { sku_id: number; qty: number; cost: number | null }[];
}

export const fmtDay = (d: string | null) => (d ? new Date(`${d}T12:00:00+03:00`).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" }) : "—");
