import "server-only";
import { and, asc, gt, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import type { DealRule, PriceTier } from "@/lib/pricing";

export function toDealRule(d: typeof s.deals.$inferSelect): DealRule {
  return {
    id: d.id,
    name: d.name,
    badge: d.badge,
    startsAt: d.startsAt.toISOString(),
    endsAt: d.endsAt.toISOString(),
    inStore: d.inStore,
    onWeb: d.onWeb,
    kind: d.kind,
    value: d.value,
    minQty: Number(d.minQty),
    scope: d.scope,
    targetIds: d.targetIds ?? [],
    active: d.active,
  };
}

/** Deals that are running or still to come (the till keeps them, so an offline till still starts and stops them on time). */
export async function currentDeals(): Promise<DealRule[]> {
  const rows = await db.select().from(s.deals).where(and(gt(s.deals.endsAt, new Date()), sql`${s.deals.active}`)).orderBy(asc(s.deals.startsAt));
  return rows.map(toDealRule);
}

/** skuId → bulk price tiers */
export async function allTiers(): Promise<Map<number, PriceTier[]>> {
  const rows = await db.select().from(s.skuPriceTiers).orderBy(asc(s.skuPriceTiers.skuId), asc(s.skuPriceTiers.minQty));
  const m = new Map<number, PriceTier[]>();
  for (const r of rows) m.set(r.skuId, [...(m.get(r.skuId) ?? []), { minQty: Number(r.minQty), price: r.price }]);
  return m;
}
