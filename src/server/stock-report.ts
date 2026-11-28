import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { Check } from "./ledger";
import { loadLedger } from "./ledger";
import { listBatches, type BatchRow } from "./batches";
import { takeLines, takeTotals, type TakeLine } from "./stock-take";
import { BRAND } from "@brand/brand";

/**
 * Monthly stock report: for every item, what was on the shelf at the start of the month, what came
 * in, what went out and why, and what is left, in quantity and at buying price. Every column is a
 * slice of the stock movement ledger, so opening + movements = closing for every item.
 */

export type StockRow = {
  skuId: number;
  category: string;
  brand: string | null;
  item: string;
  code: string;
  unitCost: number | null;
  reorderLevel: number;
  opening: number;
  received: number;
  sold: number;
  returned: number;
  expired: number;
  damaged: number;
  counted: number;
  corrections: number;
  closing: number;
  /** from the sales ledger: what these units sold for, and their recorded cost */
  salesValue: number;
  costOfSales: number;
  /** units sold per day this month */
  rate: number;
  lastSale: string | null;
};

export type StockReport = {
  month: string;
  label: string;
  from: string;
  to: string;
  partial: boolean;
  location: string;
  generatedAt: Date;
  rows: StockRow[];
  takes: { id: number; name: string; status: string; postedAt: Date | null; lines: TakeLine[]; totals: ReturnType<typeof takeTotals> }[];
  batches: BatchRow[];
  writeOffs: { at: Date; item: string; reason: string; qty: number; value: number; note: string | null; by: string | null }[];
  checks: Check[];
};

const pad = (n: number) => String(n).padStart(2, "0");
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export async function getStockReport(month: string, today: string): Promise<StockReport> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Month must be YYYY-MM");
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const monthEnd = `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  const to = today < monthEnd ? today : monthEnd;
  if (to < from) throw new Error("That month hasn't started");
  const startTs = `${from}T00:00:00+03:00`;
  const endTs = new Date(new Date(`${monthEnd}T00:00:00+03:00`).getTime() + 86400_000).toISOString();

  const [[loc], raw, ledger, takeRows, writeOffs, integrity] = await Promise.all([
    db.execute(sql`select id, name from locations where is_web_fulfilment limit 1`).then((r) => r.rows as { id: number; name: string }[]),
    db
      .execute(sql`
        with mv as (
          select m.sku_id,
            coalesce(sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz), 0) after_start,
            coalesce(sum(m.qty_delta) filter (where m.created_at >= ${endTs}::timestamptz), 0) after_end,
            coalesce(sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason in ('receive','opening','transfer_in')), 0) received,
            coalesce(-sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason in ('sale','web_order')), 0) sold,
            coalesce(sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason in ('sale_void','web_order_cancel','return')), 0) returned,
            coalesce(-sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason = 'expired'), 0) expired,
            coalesce(-sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason = 'damage'), 0) damaged,
            coalesce(sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason = 'count'), 0) counted,
            coalesce(sum(m.qty_delta) filter (where m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz and m.reason in ('adjustment','transfer_out')), 0) corrections,
            max(m.created_at) filter (where m.reason in ('sale','web_order')) last_sale
          from stock_movements m join locations l on l.id = m.location_id and l.is_web_fulfilment
          group by m.sku_id
        )
        select k.id, coalesce(c.name, 'Uncategorised') category, c.sort_order, coalesce(br.display_name, br.name) brand,
               p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, k.code, k.cost, k.reorder_level::float reorder_level,
               coalesce(sl.qty, 0)::float now, coalesce(mv.after_start, 0)::float after_start, coalesce(mv.after_end, 0)::float after_end,
               coalesce(mv.received, 0)::float received, coalesce(mv.sold, 0)::float sold, coalesce(mv.returned, 0)::float returned,
               coalesce(mv.expired, 0)::float expired, coalesce(mv.damaged, 0)::float damaged, coalesce(mv.counted, 0)::float counted,
               coalesce(mv.corrections, 0)::float corrections, (mv.last_sale at time zone 'Africa/Nairobi')::date::text last_sale
        from skus k join products p on p.id = k.product_id
        left join product_bases pb on pb.id = k.base_id left join categories c on c.id = p.category_id left join brands br on br.id = p.brand_id
        left join stock_levels sl on sl.sku_id = k.id and sl.location_id = (select id from locations where is_web_fulfilment limit 1)
        left join mv on mv.sku_id = k.id
        where k.stock_from_sku_id is null and (k.active or mv.sku_id is not null)
        order by c.sort_order nulls last, p.name, k.sort_order, pb.tier nulls first`)
      .then((r) => r.rows as Record<string, unknown>[]),
    loadLedger(from, to),
    db.execute(sql`select id, name, status, posted_at from stock_takes where started_at < ${endTs}::timestamptz and (posted_at is null or posted_at >= ${startTs}::timestamptz) and status <> 'cancelled' order by started_at`).then((r) => r.rows as { id: number; name: string; status: string; posted_at: string | null }[]),
    db
      .execute(sql`
        select m.created_at, p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, m.reason::text, (-m.qty_delta)::float qty, round(-m.qty_delta * coalesce(k.cost, 0))::int value, m.note, u.name by_user
        from stock_movements m join skus k on k.id = m.sku_id join products p on p.id = k.product_id left join product_bases pb on pb.id = k.base_id left join users u on u.id = m.user_id
        where m.reason in ('damage','expired') and m.created_at >= ${startTs}::timestamptz and m.created_at < ${endTs}::timestamptz order by m.created_at`)
      .then((r) => r.rows as { created_at: string; item: string; reason: string; qty: number; value: number; note: string | null; by_user: string | null }[]),
    db
      .execute(sql`
        select count(*) filter (where abs(l.qty - coalesce(m.total, 0)) > 0.0001)::int ledger_off,
               count(*) filter (where greatest(l.qty, 0) <> coalesce(b.q, 0) and l.qty - coalesce(b.q, 0) < 0)::int batches_over,
               count(*)::int n
        from stock_levels l
        left join (select sku_id, location_id, sum(qty_delta) total from stock_movements group by 1, 2) m on m.sku_id = l.sku_id and m.location_id = l.location_id
        left join (select sku_id, location_id, sum(qty_left) q from stock_batches group by 1, 2) b on b.sku_id = l.sku_id and b.location_id = l.location_id`)
      .then((r) => r.rows[0] as { ledger_off: number; batches_over: number; n: number }),
  ]);

  // sales value and recorded cost per SKU from the sales ledger (counted sales only)
  const sales = new Map<number, { value: number; cost: number }>();
  for (const x of ledger.sales.filter((s) => s.counted))
    for (const l of x.lines) {
      const v = sales.get(l.skuId) ?? { value: 0, cost: 0 };
      v.value += l.net;
      v.cost += l.cost ?? 0;
      sales.set(l.skuId, v);
    }
  const days = Number(to.slice(8, 10));
  const rows: StockRow[] = raw.map((r) => {
    const now = Number(r.now);
    const opening = r4(now - Number(r.after_start));
    const closing = r4(now - Number(r.after_end));
    const sold = Number(r.sold);
    return {
      skuId: Number(r.id),
      category: String(r.category),
      brand: (r.brand as string) ?? null,
      item: String(r.item),
      code: String(r.code),
      unitCost: r.cost == null ? null : Number(r.cost),
      reorderLevel: Number(r.reorder_level),
      opening,
      received: Number(r.received),
      sold,
      returned: Number(r.returned),
      expired: Number(r.expired),
      damaged: Number(r.damaged),
      counted: Number(r.counted),
      corrections: Number(r.corrections),
      closing,
      salesValue: sales.get(Number(r.id))?.value ?? 0,
      costOfSales: sales.get(Number(r.id))?.cost ?? 0,
      rate: days ? sold / days : 0,
      lastSale: (r.last_sale as string) ?? null,
    };
  });

  const takes = await Promise.all(
    takeRows.map(async (t) => {
      const lines = await takeLines(t.id);
      return { id: t.id, name: t.name, status: t.status, postedAt: t.posted_at ? new Date(t.posted_at) : null, lines, totals: takeTotals(lines) };
    }),
  );
  const batches = (await listBatches({ onlyLeft: true })).filter((b) => b.daysLeft != null && b.daysLeft <= 90);

  const checks: Check[] = [];
  const add = (area: string, check: string, ok: boolean | "warn" | "info", detail: string) => checks.push({ area, check, result: ok === true ? "PASS" : ok === "warn" ? "WARN" : ok === "info" ? "INFO" : "FAIL", detail });
  const off = rows.filter((x) => Math.abs(r4(x.opening + x.received - x.sold + x.returned - x.expired - x.damaged + x.counted + x.corrections) - x.closing) > 0.0001);
  add("Stock", "Opening + movements = closing for every item", !off.length, off.length ? `${off.length} item(s) differ: ${off.slice(0, 10).map((x) => x.code).join(", ")}` : `${rows.length} items checked`);
  add("Stock", "Stock levels equal the sum of all their movements", !integrity.ledger_off, integrity.ledger_off ? `${integrity.ledger_off} item(s) where the level doesn't match its history` : `${integrity.n} stock levels re-added from their full history`);
  add("Batches", "Batches never hold more than the stock level", !integrity.batches_over, integrity.batches_over ? `${integrity.batches_over} item(s)` : "Every batch quantity is covered by stock on hand");
  const neg = rows.filter((x) => x.closing < 0);
  if (neg.length) add("Stock", "No item below zero at month end", "warn", `${neg.length} item(s) closed below zero (sold before they were received or counted): ${neg.slice(0, 10).map((x) => x.item).join(", ")}`);
  const noCost = rows.filter((x) => x.unitCost == null && (x.closing || x.sold));
  if (noCost.length) add("Value", "Every item has a buying price", "warn", `${noCost.length} item(s) have no buying price, so they are valued at 0`);
  const openTakes = takes.filter((t) => t.status === "counting");
  if (openTakes.length) add("Stock take", "Stock takes posted", "warn", `${openTakes.map((t) => t.name).join(", ")} still counting: differences are not in this report until posted`);
  if (!takes.some((t) => t.status === "posted")) add("Stock take", "A stock take was posted this month", "info", "No stock take was posted in this month");
  const exp = batches.filter((b) => (b.daysLeft ?? 0) < 0);
  if (exp.length) add("Shelf life", "No expired stock on the shelf", "warn", `${exp.length} expired batch(es) still counted in stock: ${exp.slice(0, 8).map((b) => `${b.item} (${b.batchNo ?? "#" + b.id})`).join(", ")}`);

  return {
    month,
    label: new Date(`${from}T12:00:00+03:00`).toLocaleDateString("en-KE", { month: "long", year: "numeric" }),
    from,
    to,
    partial: to < monthEnd,
    location: loc?.name ?? BRAND.name,
    generatedAt: new Date(),
    rows,
    takes,
    batches,
    writeOffs: writeOffs.map((w) => ({ at: new Date(w.created_at), item: w.item, reason: w.reason, qty: w.qty, value: w.value, note: w.note, by: w.by_user })),
    checks,
  };
}
