import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { allWords } from "@/server/search";
import { LinkBtn, PageHeader, btnGhost, input, td, th } from "@/components/ui";

export const metadata = { title: "Products" };

type Row = { id: number; web_id: string | null; name: string; brand: string | null; category: string | null; tint_mode: string; bases: string | null; skus: number; active: boolean; web_visible: boolean };

export default async function ProductsPage(props: PageProps<"/admin/products">) {
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const rows = (
    await db.execute(sql`
      select p.id, p.web_id, p.name, coalesce(b.display_name, b.name) brand, c.name category, p.tint_mode, p.active, p.web_visible,
             (select string_agg(pb.name, ' / ' order by pb.tier) from product_bases pb where pb.product_id=p.id) bases,
             (select count(*)::int from skus k where k.product_id=p.id and k.active) skus
      from products p left join brands b on b.id=p.brand_id left join categories c on c.id=p.category_id
      where ${q} = '' or p.name ilike ${"%" + q + "%"} or b.name ilike ${"%" + q + "%"} or b.display_name ilike ${"%" + q + "%"}
            or ${allWords(sql`p.name || ' ' || coalesce(b.display_name, b.name, '') || ' ' || coalesce(c.name, '')`, q)}
      order by c.sort_order, p.name`)
  ).rows as Row[];
  return (
    <>
      <PageHeader eyebrow="Catalogue" title="Products" sub="Sizes, tint bases, prices and barcodes" actions={<LinkBtn href="/admin/products/new">New product</LinkBtn>} />
      <form className="mb-4 flex gap-2"><input name="q" defaultValue={q} placeholder="Search" className={`${input} flex-1`} /><button className={btnGhost}>Search</button></form>
      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream"><tr><th className={th}>Product</th><th className={th}>Category</th><th className={th}>Colour</th><th className={`${th} text-right`}>SKUs</th><th className={th}>Web</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className={`hover:bg-stone-50 ${r.active ? "" : "opacity-50"}`}>
                <td className={td}><Link href={`/admin/products/${r.id}`} className="font-medium hover:underline">{r.name}</Link><div className="text-xs text-stone-500">{r.brand}{r.web_id && ` · site id ${r.web_id}`}</div></td>
                <td className={td}>{r.category}</td>
                <td className={td}>{r.tint_mode === "tint" ? <>Tinted · {r.bases}</> : r.tint_mode === "fixed" ? "Fixed colours" : "—"}</td>
                <td className={`${td} text-right`}>{r.skus}</td>
                <td className={td}>{r.web_visible ? "shown" : "hidden"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
