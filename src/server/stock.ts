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

  await tx.insert(s.stockMovements).values({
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
  });

  return { skuId: holderId, qtyAfter };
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
