import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { dealLabel, type DealRule } from "@/lib/pricing";

/** "2026-11-27T00:00" typed in Nairobi → Date */
export const fromLocal = (v: string) => new Date(`${v.length === 16 ? `${v}:00` : v}+03:00`);
/** Date → "2026-11-27T00:00" in Nairobi, for <input type="datetime-local"> */
export const toLocal = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 16);

export const fmtWhen = (d: Date | string) =>
  new Date(d).toLocaleString("en-KE", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });

export function dealState(d: { active: boolean; startsAt: Date; endsAt: Date }, now = new Date()): "live" | "scheduled" | "paused" | "ended" {
  if (d.endsAt <= now) return "ended";
  if (!d.active) return "paused";
  return d.startsAt <= now ? "live" : "scheduled";
}

export const ruleText = (d: Pick<DealRule, "kind" | "value" | "minQty">) => dealLabel(d);

export type TargetOption = { id: number; label: string; sub?: string };

/** Everything the deal form can pick from, per scope. */
export async function targetOptions(): Promise<Record<"brands" | "categories" | "products" | "skus", TargetOption[]>> {
  const [brands, cats, prods, skus] = await Promise.all([
    db.execute(sql`select id, coalesce(display_name, name) label from brands order by 2`),
    db.execute(sql`select id, name label from categories order by sort_order, name`),
    db.execute(sql`select p.id, p.name label, coalesce(b.display_name, b.name) sub from products p left join brands b on b.id = p.brand_id where p.active order by b.name nulls last, p.name`),
    db.execute(sql`
      select k.id, p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') label, 'KES ' || to_char(k.price, 'FM999,999,999') sub
      from skus k join products p on p.id = k.product_id left join product_bases pb on pb.id = k.base_id
      where k.active and p.active order by p.name, k.sort_order, pb.tier nulls first`),
  ]);
  const map = (r: { rows: unknown[] }) => r.rows as TargetOption[];
  return { brands: map(brands), categories: map(cats), products: map(prods), skus: map(skus) };
}

/** "Brand A, Brand B" / "3 products" etc. */
export async function scopeText(d: { scope: DealRule["scope"]; targetIds: number[] }): Promise<string> {
  if (d.scope === "all") return "Everything in the shop";
  if (!d.targetIds.length) return "Nothing selected";
  const table = { brands: "brands", categories: "categories", products: "products", skus: "skus" }[d.scope];
  const col = d.scope === "brands" ? "coalesce(display_name, name)" : d.scope === "skus" ? "code" : "name";
  const names = (await db.execute(sql`select ${sql.raw(col)} n from ${sql.raw(table)} where id = any(${`{${d.targetIds.join(",")}}`}::int[]) order by 1`)).rows.map((r) => String((r as { n: string }).n));
  const noun = { brands: "brand", categories: "category", products: "product", skus: "item" }[d.scope];
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more ${noun === "category" ? "categories" : `${noun}s`}`;
}

export type DealStats = { receipts: number; units: number; revenue: number; savings: number; profit: number | null; web: number; store: number };

/** How each deal did: counted sales only (voids and cancelled web orders excluded). */
export async function dealStats(ids?: number[]): Promise<Map<number, DealStats>> {
  const rows = (
    await db.execute(sql`
      select l.deal_id, count(distinct l.sale_id)::int receipts, sum(l.qty)::float units, sum(l.line_total)::int revenue,
             sum(round((coalesce(l.list_price, l.unit_price) - l.unit_price) * l.qty))::int savings,
             sum(case when l.unit_cost is null then null else l.line_total - round(l.unit_cost * l.qty) end)::int profit,
             count(distinct l.sale_id) filter (where sa.channel = 'web')::int web,
             count(distinct l.sale_id) filter (where sa.channel = 'pos')::int store
      from sale_lines l join sales sa on sa.id = l.sale_id
      where l.deal_id is not null and sa.status in ('completed','fulfilled')
        ${ids?.length ? sql`and l.deal_id = any(${`{${ids.join(",")}}`}::int[])` : sql``}
      group by l.deal_id`)
  ).rows as (DealStats & { deal_id: number })[];
  return new Map(rows.map((r) => [r.deal_id, r]));
}

