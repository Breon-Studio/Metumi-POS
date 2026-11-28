import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { targetOptions, toLocal } from "@/server/deals";
import type { DealDraft, Preset, PreviewSku } from "./DealForm";

export async function previewSkus(): Promise<PreviewSku[]> {
  const r = await db.execute(sql`
    select k.id, p.id "productId", p.brand_id "brandId", p.category_id "categoryId",
           p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') label, k.price, k.cost
    from skus k join products p on p.id = k.product_id left join product_bases pb on pb.id = k.base_id
    where k.active and p.active order by p.name, k.sort_order, pb.tier nulls first`);
  return r.rows as PreviewSku[];
}

/** Nairobi midnight on a given day → datetime-local string */
const at = (y: number, m: number, d: number, h = 0, min = 0) => toLocal(new Date(Date.UTC(y, m, d, h - 3, min)));

/** Black Friday = the day after the fourth Thursday of November. */
function blackFriday(year: number) {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 Sun … 4 Thu
  const firstThu = 1 + ((4 - first + 7) % 7);
  return firstThu + 21 + 1;
}

export function presets(now = new Date()): Preset[] {
  const y = now.getUTCFullYear();
  const bfYear = now > new Date(Date.UTC(y, 10, blackFriday(y) + 3)) ? y + 1 : y;
  const bf = blackFriday(bfYear);
  const xmasYear = now > new Date(Date.UTC(y, 11, 27)) ? y + 1 : y;
  const today = toLocal(now).slice(0, 10);
  return [
    { label: `Black Friday ${bfYear}`, draft: { name: `Black Friday ${bfYear}`, badge: "BLACK FRIDAY", startsAt: at(bfYear, 10, bf), endsAt: at(bfYear, 10, bf + 3, 23, 59), kind: "percent", value: 15 } },
    { label: `Cyber Monday ${bfYear}`, draft: { name: `Cyber Monday ${bfYear}`, badge: "CYBER MONDAY", startsAt: at(bfYear, 10, bf + 3), endsAt: at(bfYear, 10, bf + 3, 23, 59), inStore: false, onWeb: true, kind: "percent", value: 10 } },
    { label: "Christmas", draft: { name: `Christmas ${xmasYear}`, badge: "FESTIVE", startsAt: at(xmasYear, 11, 15), endsAt: at(xmasYear, 11, 31, 23, 59), kind: "percent", value: 10 } },
    { label: "This weekend", draft: { name: "Weekend offer", badge: "WEEKEND", startsAt: `${today}T08:00`, endsAt: toLocal(new Date(now.getTime() + 3 * 86400_000)).slice(0, 10) + "T20:00" } },
  ];
}

export async function formProps(deal: DealDraft) {
  const [options, skus] = await Promise.all([targetOptions(), previewSkus()]);
  return { deal, options, skus, presets: presets() };
}

export function blankDraft(now = new Date()): DealDraft {
  const start = new Date(now.getTime() + 86400_000);
  const day = toLocal(start).slice(0, 10);
  return { name: "", badge: "", description: "", startsAt: `${day}T00:00`, endsAt: toLocal(new Date(start.getTime() + 3 * 86400_000)).slice(0, 10) + "T23:59", inStore: true, onWeb: true, kind: "percent", value: "", minQty: 1, scope: "all", targetIds: [] };
}
