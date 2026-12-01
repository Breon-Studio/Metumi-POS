import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { oldestUnpaidSql } from "./credit-age";

const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];

export async function todaySummary() {
  const [sales] = await rows<{ n: number; total: number }>(sql`
    select count(*)::int n, coalesce(sum(total),0)::int total from sales
    where channel='pos' and status='completed'
      and (sold_at at time zone 'Africa/Nairobi')::date = (now() at time zone 'Africa/Nairobi')::date`);
  const byMethod = await rows<{ method: string; amount: number }>(sql`
    select p.method, sum(p.amount)::int amount from payments p join sales s on s.id=p.sale_id
    where s.status='completed' and (s.sold_at at time zone 'Africa/Nairobi')::date = (now() at time zone 'Africa/Nairobi')::date
    group by p.method order by 2 desc`);
  const [orders] = await rows<{ n: number }>(sql`select count(*)::int n from sales where channel='web' and status in ('open','confirmed')`);
  const [unverified] = await rows<{ n: number; amount: number }>(sql`
    select count(*)::int n, coalesce(sum(amount),0)::int amount from payments where method='mpesa_manual' and status='pending'`);
  return { sales, byMethod, openOrders: orders.n, unverified };
}

export async function lowStock(limit = 50) {
  return rows<{ sku_id: number; code: string; product: string; label: string; base: string | null; qty: number; reorder_level: number }>(sql`
    select k.id sku_id, k.code, p.name product, k.label, b.name base,
           coalesce(sum(l.qty),0)::float qty, k.reorder_level::float reorder_level
    from skus k join products p on p.id=k.product_id
    left join product_bases b on b.id=k.base_id
    left join stock_levels l on l.sku_id=k.id
    where k.active and p.active and k.stock_from_sku_id is null
    group by k.id, p.name, b.name
    having coalesce(sum(l.qty),0) <= k.reorder_level and k.reorder_level > 0
       or coalesce(sum(l.qty),0) < 0
    order by coalesce(sum(l.qty),0) - k.reorder_level
    limit ${limit}`);
}

export async function salesByDay(days = 14) {
  return rows<{ day: string; total: number; n: number }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day,
           coalesce(sum(s.total),0)::int total, count(s.id)::int n
    from generate_series((now() at time zone 'Africa/Nairobi')::date - ${days - 1}::int, (now() at time zone 'Africa/Nairobi')::date, interval '1 day') d
    left join sales s on (s.sold_at at time zone 'Africa/Nairobi')::date = d::date and s.status in ('completed','fulfilled')
    group by d order by d`);
}

export async function topTints(days = 30) {
  return rows<{ chart: string; code: string; name: string; hex: string; n: number; litres: number }>(sql`
    select colour_chart chart, colour_code code, colour_name name, colour_hex hex, count(*)::int n,
           coalesce(sum(l.qty * case k.pack_unit when 'L' then k.pack_qty when 'ml' then k.pack_qty/1000 else 0 end),0)::float litres
    from sale_lines l join sales s on s.id=l.sale_id join skus k on k.id=l.sku_id
    where l.colour_code is not null and l.colour_chart is not null and s.status in ('completed','fulfilled','open','confirmed')
      and s.sold_at > now() - (${days}::int * interval '1 day')
    group by 1,2,3,4 order by litres desc limit 10`);
}

/** The dashboard's "money and stock" figures: credit, stock value and the latest stock take. */
export async function dashboardTotals() {
  const [credit] = await rows<{ owed: number; customers: number; old: number }>(sql`
    with b as (select customer_id, sum(amount) balance from customer_ledger group by 1 having sum(amount) > 0)
    select coalesce(sum(balance), 0)::int owed, count(*)::int customers,
           count(*) filter (where ${oldestUnpaidSql(sql`b.customer_id`)} < now() - interval '30 days')::int old
    from b`);
  const [stock] = await rows<{ value: number }>(sql`
    select coalesce(sum(l.qty * k.cost), 0)::int value from stock_levels l join skus k on k.id = l.sku_id where l.qty > 0`);
  const [take] = await rows<{ id: number; name: string; status: string; at: string }>(sql`
    select id, name, status, coalesce(posted_at, started_at) at from stock_takes where status <> 'cancelled' order by started_at desc limit 1`);
  return { credit, stockValue: stock.value, lastTake: take ?? null };
}

/** What the till shows first: best-selling products (60 days) and most-mixed shades (90 days), best first. */
export async function popularForTill() {
  const products = await rows<{ id: number }>(sql`
    select k.product_id id from sale_lines l join sales s on s.id = l.sale_id join skus k on k.id = l.sku_id
    where s.status in ('completed','fulfilled') and s.sold_at > now() - interval '60 days'
    group by 1 order by count(distinct s.id) desc limit 24`);
  const colours = await rows<{ id: number }>(sql`
    select l.colour_id id from sale_lines l join sales s on s.id = l.sale_id
    where l.colour_id is not null and s.status in ('completed','fulfilled') and s.sold_at > now() - interval '90 days'
    group by 1 order by count(*) desc limit 40`);
  return { products: products.map((r) => Number(r.id)), colours: colours.map((r) => Number(r.id)) };
}
