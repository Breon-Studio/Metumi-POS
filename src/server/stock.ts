import "server-only";
import { eq, sql } from "drizzle-orm";
import { schema as s, type Tx } from "@/db";

type MovementInput = {
  skuId: number;
  locationId: number;
  qtyDelta: number;
  reason: (typeof s.movementReasonEnum.enumValues)[number];
  saleId?: string | null;
  receiptId?: number | null;
  unitCost?: number | null;
  note?: string | null;
  userId?: number | null;
  /** stock coming in: the batch details to record (deliveries) */
  batch?: { batchNo?: string | null; expiresOn?: string | null } | null;
  /** take from / put back into this batch first (e.g. writing off one expired batch) */
  batchId?: number | null;
};

/**
 * Apply a stock movement inside a transaction.
 * Break-bulk SKUs (stockFromSkuId) move their parent's stock instead, scaled by stockFactor.
 * Returns the resulting quantity of the SKU that physically holds the stock.
 */
export async function applyMovement(tx: Tx, m: MovementInput): Promise<{ skuId: number; qtyAfter: number }> {
  const [sku] = await tx
    .select({ id: s.skus.id, from: s.skus.stockFromSkuId, factor: s.skus.stockFactor })
    .from(s.skus)
    .where(eq(s.skus.id, m.skuId));
  if (!sku) throw new Error(`Unknown SKU ${m.skuId}`);

  const holderId = sku.from ?? sku.id;
  const delta = sku.from ? m.qtyDelta * Number(sku.factor) : m.qtyDelta;

  const res = await tx.execute(sql`
    insert into stock_levels (sku_id, location_id, qty, updated_at)
    values (${holderId}, ${m.locationId}, ${delta}, now())
    on conflict (sku_id, location_id)
    do update set qty = stock_levels.qty + excluded.qty, updated_at = now()
    returning qty
  `);
  const qtyAfter = Number((res.rows[0] as { qty: string }).qty);

  const [mv] = await tx.insert(s.stockMovements).values({
    skuId: holderId,
    locationId: m.locationId,
    qtyDelta: delta,
    qtyAfter,
    reason: m.reason,
    saleId: m.saleId ?? null,
    receiptId: m.receiptId ?? null,
    unitCost: m.unitCost ?? null,
    note: sku.from ? `${m.note ?? ""} (via SKU ${m.skuId})`.trim() : (m.note ?? null),
    userId: m.userId ?? null,
  }).returning({ id: s.stockMovements.id });

  await moveBatches(tx, {
    qtyBefore: qtyAfter - delta,
    skuId: holderId,
    locationId: m.locationId,
    delta,
    reason: m.reason,
    movementId: mv.id,
    saleId: m.saleId ?? null,
    receiptId: m.receiptId ?? null,
    unitCost: sku.from ? null : (m.unitCost ?? null),
    batch: m.batch ?? null,
    batchId: m.batchId ?? null,
  });

  return { skuId: holderId, qtyAfter };
}

type BatchMove = {
  /** stock level before this movement: below zero means items were sold that the system didn't have */
  qtyBefore: number;
  skuId: number;
  locationId: number;
  delta: number;
  reason: (typeof s.movementReasonEnum.enumValues)[number];
  movementId: number;
  saleId: string | null;
  receiptId: number | null;
  unitCost: number | null;
  batch: { batchNo?: string | null; expiresOn?: string | null } | null;
  batchId: number | null;
};

const r4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Keep batches in step with a stock movement.
 *  out (sale, damage, count down…) → from the named batch first, then first-to-expire (FEFO), then oldest
 *  back in from a void/cancel      → into the batches that sale took from
 *  in (delivery, count up, return) → a new batch (or the named one)
 * Stock with no batch left to take from (e.g. sold before batches were tracked) is simply not traced.
 */
async function moveBatches(tx: Tx, m: BatchMove) {
  const log = (batchId: number, qtyDelta: number) =>
    tx.insert(s.batchMovements).values({ batchId, movementId: m.movementId, saleId: m.saleId, reason: m.reason, qtyDelta });
  const bump = (batchId: number, qtyDelta: number) => tx.execute(sql`update stock_batches set qty_left = round((qty_left + ${qtyDelta})::numeric, 4) where id = ${batchId}`);

  if (m.delta < 0) {
    let need = -m.delta;
    const rows = (
      await tx.execute(sql`
        select id, qty_left::float q from stock_batches
        where sku_id = ${m.skuId} and location_id = ${m.locationId} and qty_left > 0
        order by (id = ${m.batchId ?? 0}) desc, expires_on asc nulls last, received_at asc, id asc
        for update`)
    ).rows as { id: number; q: number }[];
    for (const b of rows) {
      if (need <= 0) break;
      const take = r4(Math.min(need, b.q));
      await bump(b.id, -take);
      await log(b.id, -take);
      need = r4(need - take);
    }
    return;
  }
  if (m.delta === 0) return;

  let left = m.delta;
  if ((m.reason === "sale_void" || m.reason === "web_order_cancel") && m.saleId) {
    const taken = (
      await tx.execute(sql`
        select bm.batch_id id, (-sum(bm.qty_delta))::float q from batch_movements bm join stock_batches b on b.id = bm.batch_id
        where bm.sale_id = ${m.saleId} and b.sku_id = ${m.skuId} group by bm.batch_id having sum(bm.qty_delta) < 0 order by bm.batch_id`)
    ).rows as { id: number; q: number }[];
    for (const b of taken) {
      if (left <= 0) break;
      const back = r4(Math.min(left, b.q));
      await bump(b.id, back);
      await log(b.id, back);
      left = r4(left - back);
    }
    if (left <= 0) return;
  }
  // stock arriving after an oversale first covers the units already sold
  const deficit = Math.max(0, Math.min(left, -m.qtyBefore));
  if (m.batchId) {
    await bump(m.batchId, left - deficit);
    await log(m.batchId, left);
    if (deficit) await tx.insert(s.batchMovements).values({ batchId: m.batchId, movementId: m.movementId, reason: "adjustment", qtyDelta: -deficit });
    return;
  }
  const [b] = await tx
    .insert(s.stockBatches)
    .values({
      skuId: m.skuId,
      locationId: m.locationId,
      batchNo: m.batch?.batchNo?.trim() || null,
      expiresOn: m.batch?.expiresOn || null,
      source: m.reason === "receive" ? "receive" : m.reason === "opening" ? "opening" : m.reason === "return" ? "return" : m.reason === "count" ? "count" : "adjustment",
      receiptId: m.receiptId,
      unitCost: m.unitCost,
      qtyIn: left,
      qtyLeft: r4(left - deficit),
    })
    .returning({ id: s.stockBatches.id });
  await log(b.id, left);
  if (deficit) await tx.insert(s.batchMovements).values({ batchId: b.id, movementId: m.movementId, reason: "adjustment", qtyDelta: -deficit });
}

/** Set an absolute count (stock take). Records the difference as a 'count' movement. */
export async function setCount(tx: Tx, skuId: number, locationId: number, counted: number, userId: number, note?: string) {
  const res = await tx.execute(sql`
    select qty from stock_levels where sku_id = ${skuId} and location_id = ${locationId} for update
  `);
  const current = res.rows.length ? Number((res.rows[0] as { qty: string }).qty) : 0;
  const diff = counted - current;
  if (diff === 0) return { qtyAfter: current };
  return applyMovement(tx, { skuId, locationId, qtyDelta: diff, reason: "count", userId, note });
}
