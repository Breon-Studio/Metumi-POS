import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { LinkBtn, PageHeader, input, td, th, btnGhost } from "@/components/ui";
import { kes } from "@/lib/units";

type Row = { sku_id: number; code: string; product: string; brand: string | null; category: string | null; label: string; base: string | null; qty: number; reorder_level: number; cost: number | null; price: number; parent: string | null };

export default async function StockPage(props: PageProps<"/admin/stock">) {
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const filter = typeof sp.filter === "string" ? sp.filter : "";
  const like = `%${q}%`;

  const rows = (
    await db.execute(sql`
      select k.id sku_id, k.code, p.name product, coalesce(br.display_name, br.name) brand, c.name category, k.label, b.name base,
             coalesce(sum(l.qty),0)::float qty, k.reorder_level::float reorder_level, k.cost, k.price,
             pk.code parent
      from skus k join products p on p.id=k.product_id
      left join brands br on br.id=p.brand_id
      left join categories c on c.id=p.category_id
      left join product_bases b on b.id=k.base_id
      left join stock_levels l on l.sku_id=k.id
      left join skus pk on pk.id=k.stock_from_sku_id
      where k.active and p.active
        and (${q} = '' or p.name ilike ${like} or k.code ilike ${like} or br.name ilike ${like} or br.display_name ilike ${like} or coalesce(k.barcode,'') = ${q})
      group by k.id, p.name, br.name, br.display_name, c.name, b.name, pk.code, c.sort_order
      having ${filter} <> 'low' or coalesce(sum(l.qty),0) <= k.reorder_level or coalesce(sum(l.qty),0) < 0
      order by c.sort_order, p.name, b.name nulls first, k.sort_order
      limit 600`)
  ).rows as Row[];

  const value = rows.reduce((a, r) => a + Math.max(0, r.qty) * (r.cost ?? 0), 0);
  const counted = rows.filter((r) => r.qty !== 0).length;

  return (
    <>
      <PageHeader eyebrow="Inventory"
        title="Stock"
        sub={`${rows.length} SKUs shown · ${counted} with stock recorded · value at cost ${kes(value)}`}
        actions={<><LinkBtn href="/admin/stock/receive">Receive delivery</LinkBtn><a href="/api/admin/export/stock" className={btnGhost}>Export CSV</a></>}
      />
      {typeof sp.received === "string" && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">Delivery #{sp.received} received and stock updated.</p>}
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search product, brand, SKU code or barcode" className={`${input} min-w-64 flex-1`} />
        <select name="filter" defaultValue={filter} className={input}>
          <option value="">All</option>
          <option value="low">Low / negative only</option>
        </select>
        <button className={btnGhost}>Filter</button>
      </form>
      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream">
            <tr>
              <th className={th}>Product</th><th className={th}>Base</th><th className={th}>Size</th><th className={th}>SKU</th>
              <th className={`${th} text-right`}>On hand</th><th className={`${th} text-right`}>Reorder at</th><th className={`${th} text-right`}>Price</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.sku_id} className="hover:bg-stone-50">
                <td className={td}><Link className="hover:underline" href={`/admin/stock/${r.sku_id}`}>{r.product}</Link><div className="text-xs text-stone-500">{r.brand} · {r.category}</div></td>
                <td className={td}>{r.base ?? "—"}</td>
                <td className={td}>{r.label}</td>
                <td className={`${td} font-mono text-xs`}>{r.code}</td>
                <td className={`${td} text-right font-medium ${r.qty < 0 ? "text-red-600" : r.qty <= r.reorder_level && r.reorder_level > 0 ? "text-amber-700" : ""}`}>
                  {r.parent ? <span className="text-xs text-stone-500">from {r.parent}</span> : r.qty}
                </td>
                <td className={`${td} text-right`}>{r.reorder_level || "—"}</td>
                <td className={`${td} text-right`}>{kes(r.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
