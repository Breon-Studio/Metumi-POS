import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { allWords } from "@/server/search";
import { FilterBar, PageHeader, ShowMore, TableCard, input, pageSize, param, select, td, th, when } from "@/components/ui";
import { REASON } from "@/lib/stock-reasons";

export const metadata = { title: "Stock history" };

type Row = { id: number; created_at: string; sku_id: number; item: string; code: string; reason: string; qty: number; after: number; note: string | null; by_user: string | null; location: string; sale_id: string | null; sale_no: string | null; receipt_id: number | null; receipt_ref: string | null };

const fmtQty = (x: number) => x.toLocaleString("en-KE", { maximumFractionDigits: 2 });

/** Every stock movement across all items: who changed what, when and why. */
export default async function StockHistoryPage(props: PageProps<"/admin/stock/history">) {
  const sp = await props.searchParams;
  const q = param(sp.q), reason = param(sp.reason), user = Number(param(sp.user)) || 0, from = param(sp.from), to = param(sp.to);
  const n = pageSize(sp);
  const like = `%${q}%`;
  const reasonOk = reason in REASON ? reason : "";
  const [rows, users] = await Promise.all([
    db.execute(sql`
      select m.id, m.created_at, m.sku_id, p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, k.code, m.reason::text reason,
             m.qty_delta::float qty, m.qty_after::float after, m.note, u.name by_user, l.code location,
             m.sale_id, s.number sale_no, m.receipt_id, g.reference receipt_ref
      from stock_movements m
      join skus k on k.id = m.sku_id join products p on p.id = k.product_id left join product_bases pb on pb.id = k.base_id
      join locations l on l.id = m.location_id left join users u on u.id = m.user_id
      left join sales s on s.id = m.sale_id left join goods_receipts g on g.id = m.receipt_id
      where (${reasonOk} = '' or m.reason::text = ${reasonOk})
        and (${user} = 0 or m.user_id = ${user})
        and (${from} = '' or (m.created_at at time zone 'Africa/Nairobi')::date >= ${from || "1970-01-01"}::date)
        and (${to} = '' or (m.created_at at time zone 'Africa/Nairobi')::date <= ${to || "1970-01-01"}::date)
        and (${q} = '' or p.name ilike ${like} or k.code ilike ${like} or k.barcode = ${q} or ${allWords(sql`p.name || ' ' || k.label || ' ' || coalesce(pb.name, '')`, q)}
             or m.note ilike ${like} or s.number ilike ${like} or g.reference ilike ${like})
      order by m.created_at desc, m.id desc limit ${n + 1}`),
    db.execute(sql`select id, name from users order by active desc, name`),
  ]);
  const list = (rows.rows as Row[]).slice(0, n);
  const filtered = !!(q || reasonOk || user || from || to);

  return (
    <>
      <PageHeader eyebrow="Inventory" title="Stock history" sub="Every change to stock across all items: sales, deliveries, counts, corrections and write-offs." />
      <FilterBar clear={filtered ? "/admin/stock/history" : undefined}>
        <input name="q" defaultValue={q} placeholder="Product, code, receipt or invoice no., note" className={`${input} min-w-56 flex-1`} />
        <select name="reason" defaultValue={reasonOk} className={select} aria-label="Reason">
          <option value="">Any reason</option>
          {Object.entries(REASON).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select name="user" defaultValue={user || ""} className={select} aria-label="Done by">
          <option value="">Anyone</option>
          {(users.rows as { id: number; name: string }[]).map((x) => (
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
        empty={!list.length && (filtered ? "No stock changes match." : "No stock changes yet.")}
        head={
          <>
            <th className={th}>When</th>
            <th className={th}>Item</th>
            <th className={th}>What happened</th>
            <th className={`${th} text-right`}>Change</th>
            <th className={`${th} text-right`}>Left after</th>
            <th className={th}>By</th>
          </>
        }
      >
        {list.map((r) => (
          <tr key={r.id} className="hover:bg-stone-50">
            <td className={`${td} whitespace-nowrap`}>
              {when(r.created_at)}
              <div className="text-xs text-stone-500">{r.location}</div>
            </td>
            <td className={td}>
              <Link href={`/admin/stock/${r.sku_id}`} className="hover:underline">
                {r.item}
              </Link>
              <div className="font-mono text-xs text-stone-500">{r.code}</div>
            </td>
            <td className={td}>
              {REASON[r.reason] ?? r.reason}
              {r.sale_id && (
                <>
                  {" · "}
                  <Link href={`/admin/sales/${r.sale_id}`} className="font-mono text-xs underline hover:text-brand-600">
                    {r.sale_no}
                  </Link>
                </>
              )}
              {r.receipt_id && (
                <>
                  {" · "}
                  <Link href={`/admin/stock/deliveries/${r.receipt_id}`} className="font-mono text-xs underline hover:text-brand-600">
                    {r.receipt_ref ?? `delivery #${r.receipt_id}`}
                  </Link>
                </>
              )}
              {r.note && <div className="text-xs text-stone-500">{r.note}</div>}
            </td>
            <td className={`${td} text-right font-medium ${r.qty > 0 ? "text-emerald-700" : "text-brand-700"}`}>
              {r.qty > 0 ? "+" : "−"}
              {fmtQty(Math.abs(r.qty))}
            </td>
            <td className={`${td} text-right ${r.after < 0 ? "text-amber-700" : ""}`}>{fmtQty(r.after)}</td>
            <td className={td}>{r.by_user ?? <span className="text-stone-400">—</span>}</td>
          </tr>
        ))}
      </TableCard>
      <ShowMore more={rows.rows.length > n} path="/admin/stock/history" sp={sp} n={n} />
    </>
  );
}
