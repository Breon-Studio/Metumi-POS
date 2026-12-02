import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { FilterBar, LinkBtn, PageHeader, ShowMore, TableCard, input, pageSize, param, select, td, th, when } from "@/components/ui";
import { kes } from "@/lib/units";

export const metadata = { title: "Deliveries" };

type Row = { id: number; created_at: string; reference: string | null; total: number; due_date: string | null; supplier_id: number | null; supplier: string | null; by_user: string | null; lines: number; units: number; items: string | null };

export default async function DeliveriesPage(props: PageProps<"/admin/stock/deliveries">) {
  const sp = await props.searchParams;
  const q = param(sp.q), supplier = Number(param(sp.supplier)) || 0, from = param(sp.from), to = param(sp.to);
  const n = pageSize(sp);
  const like = `%${q}%`;
  const [rows, suppliers] = await Promise.all([
    db.execute(sql`
      select g.id, g.created_at, g.reference, g.total, g.due_date, g.supplier_id, sp.name supplier, u.name by_user,
             (select count(*) from stock_movements m where m.receipt_id = g.id)::int lines,
             (select coalesce(sum(qty_delta), 0) from stock_movements m where m.receipt_id = g.id)::float units,
             (select string_agg(distinct p.name, ', ') from stock_movements m join skus k on k.id = m.sku_id join products p on p.id = k.product_id where m.receipt_id = g.id) items
      from goods_receipts g left join suppliers sp on sp.id = g.supplier_id left join users u on u.id = g.user_id
      where (${supplier} = 0 or g.supplier_id = ${supplier})
        and (${from} = '' or (g.created_at at time zone 'Africa/Nairobi')::date >= ${from || "1970-01-01"}::date)
        and (${to} = '' or (g.created_at at time zone 'Africa/Nairobi')::date <= ${to || "1970-01-01"}::date)
        and (${q} = '' or g.reference ilike ${like} or g.note ilike ${like} or sp.name ilike ${like}
             or exists (select 1 from stock_movements m join skus k on k.id = m.sku_id join products p on p.id = k.product_id
                        where m.receipt_id = g.id and (p.name ilike ${like} or k.code ilike ${like}))
             or exists (select 1 from stock_batches b where b.receipt_id = g.id and b.batch_no ilike ${like}))
      order by g.created_at desc limit ${n + 1}`),
    db.execute(sql`select id, name from suppliers order by active desc, name`),
  ]);
  const list = (rows.rows as Row[]).slice(0, n);
  const value = list.reduce((a, r) => a + r.total, 0);

  return (
    <>
      <PageHeader
        eyebrow="Inventory"
        title="Deliveries"
        sub={`${list.length}${rows.rows.length > n ? "+" : ""} deliveries · ${kes(value)} at buying price`}
        actions={<LinkBtn href="/admin/stock/receive">Receive delivery</LinkBtn>}
      />
      <FilterBar clear={q || supplier || from || to ? "/admin/stock/deliveries" : undefined}>
        <input name="q" defaultValue={q} placeholder="Invoice no., product, batch no." className={`${input} min-w-56 flex-1`} />
        <select name="supplier" defaultValue={supplier || ""} className={select} aria-label="Supplier">
          <option value="">All suppliers</option>
          {(suppliers.rows as { id: number; name: string }[]).map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <input type="date" name="from" defaultValue={from} aria-label="From" className={input} />
        <input type="date" name="to" defaultValue={to} aria-label="To" className={input} />
      </FilterBar>
      <TableCard
        cols={6}
        empty={!list.length && (q || supplier || from || to ? "No deliveries match." : "No deliveries yet.")}
        head={
          <>
            <th className={th}>Received</th>
            <th className={th}>Supplier</th>
            <th className={th}>Invoice / note</th>
            <th className={th}>Items</th>
            <th className={`${th} text-right`}>Units</th>
            <th className={`${th} text-right`}>Value</th>
          </>
        }
      >
        {list.map((r) => (
          <tr key={r.id} className="hover:bg-stone-50">
            <td className={td}>
              <Link href={`/admin/stock/deliveries/${r.id}`} className="hover:underline">
                {when(r.created_at)}
              </Link>
              {r.by_user && <div className="text-xs text-stone-500">by {r.by_user}</div>}
            </td>
            <td className={td}>{r.supplier_id ? <Link href={`/admin/suppliers/${r.supplier_id}`} className="hover:underline">{r.supplier}</Link> : <span className="text-stone-400">—</span>}</td>
            <td className={`${td} font-mono text-xs`}>
              <Link href={`/admin/stock/deliveries/${r.id}`} className="underline hover:text-brand-600">
                {r.reference ?? `#${r.id}`}
              </Link>
            </td>
            <td className={`${td} max-w-xs truncate text-stone-600`} title={r.items ?? ""}>
              {r.items}
            </td>
            <td className={`${td} text-right`}>
              {r.units} <span className="text-xs text-stone-500">({r.lines} line{r.lines === 1 ? "" : "s"})</span>
            </td>
            <td className={`${td} text-right font-medium`}>{kes(r.total)}</td>
          </tr>
        ))}
      </TableCard>
      <ShowMore more={rows.rows.length > n} path="/admin/stock/deliveries" sp={sp} n={n} />
    </>
  );
}
