import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { applyMovement } from "./stock";

export type TakeLine = {
  id: number;
  skuId: number;
  item: string;
  code: string;
  barcode: string | null;
  category: string;
  categoryId: number | null;
  snapshotQty: number;
  unitCost: number | null;
  countedQty: number | null;
  countedAt: Date | null;
  countedBy: string | null;
  /** what the system expected when this line was counted (or now, if not counted yet) */
  expectedQty: number;
  varianceQty: number | null;
  varianceValue: number | null;
  note: string | null;
  /** batches on the shelf with an expiry date, soonest first, for the count sheet */
  batches: { batchNo: string | null; expiresOn: string | null; qtyLeft: number }[];
};

export const takeNote = (id: number) => `Stock take #${id}`;

/** Snapshot every active item (in the chosen categories) at the location. */
export async function startTake(o: { name: string; locationId: number; categoryIds: number[]; blind: boolean; userId: number }) {
  return db.transaction(async (tx) => {
    const [t] = await tx.insert(s.stockTakes).values({ name: o.name, locationId: o.locationId, categoryIds: o.categoryIds, blind: o.blind, startedBy: o.userId }).returning();
    await tx.execute(sql`
      insert into stock_take_lines (take_id, sku_id, snapshot_qty, unit_cost)
      select ${t.id}, k.id, coalesce(l.qty, 0), k.cost
      from skus k join products p on p.id = k.product_id
      left join stock_levels l on l.sku_id = k.id and l.location_id = ${o.locationId}
      where k.active and p.active and k.stock_from_sku_id is null
        ${o.categoryIds.length ? sql`and p.category_id = any(${`{${o.categoryIds.join(",")}}`}::int[])` : sql``}`);
    return t.id;
  });
}

/** Lines with the expected quantity worked out at the moment each one was counted. */
export async function takeLines(takeId: number): Promise<TakeLine[]> {
  const [t] = await db.select().from(s.stockTakes).where(eq(s.stockTakes.id, takeId));
  if (!t) return [];
  const rows = (
    await db.execute(sql`
      select tl.id, tl.sku_id, p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, k.code, k.barcode,
             coalesce(c.name, 'Uncategorised') category, p.category_id, c.sort_order,
             tl.snapshot_qty::float snapshot_qty, tl.unit_cost, tl.counted_qty::float counted_qty, tl.counted_at, u.name counted_by,
             tl.expected_qty::float posted_expected, tl.variance_qty::float posted_variance, tl.note,
             -- movements since the take started, up to when it was counted (or now), not counting this take's own adjustment
             coalesce((select sum(m.qty_delta) from stock_movements m
                       where m.sku_id = tl.sku_id and m.location_id = ${t.locationId}
                         and m.created_at > ${t.startedAt.toISOString()}::timestamptz
                         and m.created_at <= coalesce(tl.counted_at, now())
                         and not (m.reason = 'count' and m.note = ${takeNote(takeId)})), 0)::float since,
             (select json_agg(json_build_object('batchNo', b.batch_no, 'expiresOn', b.expires_on, 'qtyLeft', b.qty_left::float) order by b.expires_on)
                from stock_batches b where b.sku_id = tl.sku_id and b.location_id = ${t.locationId} and b.qty_left > 0 and b.expires_on is not null) batches
      from stock_take_lines tl
      join skus k on k.id = tl.sku_id join products p on p.id = k.product_id
      left join product_bases pb on pb.id = k.base_id left join categories c on c.id = p.category_id
      left join users u on u.id = tl.counted_by
      where tl.take_id = ${takeId}
      order by c.sort_order nulls last, p.name, k.sort_order, pb.tier nulls first`)
  ).rows as Record<string, unknown>[];
  return rows.map((r) => {
    const expected = r.posted_expected != null ? Number(r.posted_expected) : Math.round((Number(r.snapshot_qty) + Number(r.since)) * 10000) / 10000;
    const counted = r.counted_qty == null ? null : Number(r.counted_qty);
    const variance = r.posted_variance != null ? Number(r.posted_variance) : counted == null ? null : Math.round((counted - expected) * 10000) / 10000;
    const cost = r.unit_cost == null ? null : Number(r.unit_cost);
    return {
      id: Number(r.id),
      skuId: Number(r.sku_id),
      item: String(r.item),
      code: String(r.code),
      barcode: (r.barcode as string) ?? null,
      category: String(r.category),
      categoryId: r.category_id == null ? null : Number(r.category_id),
      snapshotQty: Number(r.snapshot_qty),
      unitCost: cost,
      countedQty: counted,
      countedAt: r.counted_at ? new Date(r.counted_at as string) : null,
      countedBy: (r.counted_by as string) ?? null,
      expectedQty: expected,
      varianceQty: variance,
      varianceValue: variance == null ? null : Math.round(variance * (cost ?? 0)),
      note: (r.note as string) ?? null,
      batches: (r.batches as TakeLine["batches"]) ?? [],
    };
  });
}

export async function recordCount(takeId: number, lineId: number, qty: number | null, userId: number, note?: string | null) {
  const [t] = await db.select().from(s.stockTakes).where(eq(s.stockTakes.id, takeId));
  if (!t || t.status !== "counting") throw new Error("This stock take is closed");
  if (qty != null && (!Number.isFinite(qty) || qty < 0)) throw new Error("Count must be zero or more");
  await db
    .update(s.stockTakeLines)
    .set({ countedQty: qty, countedAt: qty == null ? null : new Date(), countedBy: qty == null ? null : userId, ...(note !== undefined ? { note } : {}) })
    .where(and(eq(s.stockTakeLines.id, lineId), eq(s.stockTakeLines.takeId, takeId)));
}

/** Post every counted line's difference as a 'count' movement. Uncounted lines are left as they are. */
export async function postTake(takeId: number, userId: number) {
  const lines = await takeLines(takeId);
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(s.stockTakes).where(eq(s.stockTakes.id, takeId)).for("update");
    if (!t || t.status !== "counting") throw new Error("This stock take has already been posted or cancelled");
    let posted = 0;
    for (const l of lines) {
      if (l.countedQty == null) continue;
      await tx.update(s.stockTakeLines).set({ expectedQty: l.expectedQty, varianceQty: l.varianceQty }).where(eq(s.stockTakeLines.id, l.id));
      if (l.varianceQty) {
        await applyMovement(tx, { skuId: l.skuId, locationId: t.locationId, qtyDelta: l.varianceQty, reason: "count", userId, note: takeNote(takeId) });
        posted++;
      }
    }
    await tx.update(s.stockTakes).set({ status: "posted", postedAt: new Date(), postedBy: userId }).where(eq(s.stockTakes.id, takeId));
    return posted;
  });
}

export function takeTotals(lines: TakeLine[]) {
  const counted = lines.filter((l) => l.countedQty != null);
  const short = counted.filter((l) => (l.varianceQty ?? 0) < 0);
  const over = counted.filter((l) => (l.varianceQty ?? 0) > 0);
  return {
    lines: lines.length,
    counted: counted.length,
    matched: counted.filter((l) => !l.varianceQty).length,
    short: short.length,
    over: over.length,
    shortValue: short.reduce((a, l) => a + (l.varianceValue ?? 0), 0),
    overValue: over.reduce((a, l) => a + (l.varianceValue ?? 0), 0),
    netValue: counted.reduce((a, l) => a + (l.varianceValue ?? 0), 0),
    countedValue: counted.reduce((a, l) => a + Math.round((l.countedQty ?? 0) * (l.unitCost ?? 0)), 0),
    expiredOnShelf: lines.reduce((a, l) => a + l.batches.filter((b) => b.expiresOn && b.expiresOn < new Date().toISOString().slice(0, 10)).reduce((x, b) => x + b.qtyLeft, 0), 0),
  };
}
