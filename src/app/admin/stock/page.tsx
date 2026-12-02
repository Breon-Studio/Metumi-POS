import Link from "next/link";
import { asc, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { LinkBtn, PageHeader, td, th, btnGhost } from "@/components/ui";
import { kes } from "@/lib/units";
import { allWords } from "@/server/search";
import { StockFilters } from "./StockFilters";
import { SORTS } from "./sorts";

export const metadata = { title: "Stock levels" };

type Row = {
  sku_id: number;
  code: string;
  product: string;
  brand: string | null;
  category: string | null;
  cat_sort: number | null;
  label: string;
  base: string | null;
  base_tier: number | null;
  sku_sort: number;
  qty: number;
  reorder_level: number;
  cost: number | null;
  price: number;
  parent: string | null;
};

type Level = "all" | "in" | "low" | "out" | "negative";
const LEVELS: [Level, string][] = [
  ["all", "All"],
  ["in", "In stock"],
  ["low", "Low"],
  ["out", "Out of stock"],
  ["negative", "Negative"],
];

/** Break-bulk SKUs (sold from another SKU's stock) are always "in" for filtering purposes. */
function levelOf(r: Row): Exclude<Level, "all"> {
  if (r.parent) return "in";
  if (r.qty < 0) return "negative";
  if (r.qty === 0) return "out";
  if (r.reorder_level > 0 && r.qty <= r.reorder_level) return "low";
  return "in";
}
/** "Low" also includes anything at zero or below that has a reorder level, so it works as a reorder list. */
const matches = (r: Row, l: Level) =>
  l === "all" ? true : l === "low" ? !r.parent && (levelOf(r) === "low" || (r.reorder_level > 0 && r.qty <= r.reorder_level)) : levelOf(r) === l;

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function StockPage(props: PageProps<"/admin/stock">) {
  const sp = await props.searchParams;
  const q = str(sp.q);
  const brand = /^\d+$/.test(str(sp.brand)) ? str(sp.brand) : "";
  const category = /^\d+$/.test(str(sp.category)) ? str(sp.category) : "";
  const level = (LEVELS.some(([l]) => l === sp.level) ? sp.level : "all") as Level;
  const sort = SORTS.some(([v]) => v === sp.sort) ? str(sp.sort) : "product";
  const like = `%${q}%`;

  const [rows, brands, categories] = await Promise.all([
    db.execute(sql`
      select k.id sku_id, k.code, p.name product, coalesce(br.display_name, br.name) brand, c.name category, c.sort_order cat_sort,
             k.label, b.name base, b.tier base_tier, k.sort_order sku_sort,
             coalesce(sum(l.qty),0)::float qty, k.reorder_level::float reorder_level, k.cost, k.price,
             pk.code parent
      from skus k join products p on p.id=k.product_id
      left join brands br on br.id=p.brand_id
      left join categories c on c.id=p.category_id
      left join product_bases b on b.id=k.base_id
      left join stock_levels l on l.sku_id=k.id
      left join skus pk on pk.id=k.stock_from_sku_id
      where k.active and p.active
        and (${q} = '' or p.name ilike ${like} or k.code ilike ${like} or br.name ilike ${like} or br.display_name ilike ${like} or coalesce(k.barcode,'') = ${q}
             or ${allWords(sql`p.name || ' ' || k.label || ' ' || coalesce(b.name, '') || ' ' || coalesce(br.display_name, br.name, '') || ' ' || k.code`, q)})
        and (${brand} = '' or p.brand_id = ${brand || 0}::int)
        and (${category} = '' or p.category_id = ${category || 0}::int)
      group by k.id, p.name, br.name, br.display_name, c.name, c.sort_order, b.name, b.tier, pk.code`),
    db.execute(sql`
      select br.id, coalesce(br.display_name, br.name) as name from brands br
      where exists (select 1 from products p where p.brand_id = br.id and p.active)
      order by 2`),
    db.select({ id: s.categories.id, name: s.categories.name }).from(s.categories).orderBy(asc(s.categories.sortOrder)),
  ]);
  const all = rows.rows as Row[];

  const counts = Object.fromEntries(LEVELS.map(([l]) => [l, all.filter((r) => matches(r, l)).length])) as Record<Level, number>;
  const shown = all.filter((r) => matches(r, level)).sort(comparator(sort));

  const value = shown.reduce((a, r) => a + Math.max(0, r.qty) * (r.cost ?? 0), 0);
  const units = shown.reduce((a, r) => a + (r.parent ? 0 : Math.max(0, r.qty)), 0);

  const href = (over: Record<string, string>) => {
    const p = new URLSearchParams({ q, brand, category, level, sort, ...over });
    for (const [k, v] of [...p.entries()]) if (!v || (k === "level" && v === "all") || (k === "sort" && v === "product")) p.delete(k);
    const qs = p.toString();
    return `/admin/stock${qs ? `?${qs}` : ""}`;
  };
  return (
    <>
      <PageHeader
        eyebrow="Inventory"
        title="Stock"
        sub={`${shown.length} of ${all.length} SKUs · ${units.toLocaleString()} units on hand · value at cost ${kes(value)}`}
        actions={
          <>
            <LinkBtn href="/admin/stock/receive">Receive delivery</LinkBtn>
            <a href="/api/admin/export/stock" className={btnGhost}>
              Export CSV
            </a>
          </>
        }
      />
      {typeof sp.received === "string" && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">Delivery #{sp.received} received and stock updated. <Link href={`/admin/stock/deliveries/${sp.received}`} className="underline">View the delivery</Link></p>
      )}

      <StockFilters
        q={q}
        brand={brand}
        category={category}
        level={level}
        sort={sort}
        brands={(brands.rows as { id: number; name: string }[]).map((b) => ({ id: Number(b.id), name: b.name }))}
        categories={categories}
      />

      <div role="tablist" aria-label="Stock level" className="mb-4 flex flex-wrap gap-2">
        {LEVELS.map(([l, label]) => (
          <Link
            key={l}
            role="tab"
            aria-selected={level === l}
            href={href({ level: l })}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${
              level === l ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600 hover:text-brand-600"
            }`}
          >
            {label} <span className={level === l ? "text-white/80" : "text-stone-400"}>{counts[l]}</span>
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream">
            <tr>
              <SortTh label="Product" asc="product" sort={sort} href={href} />
              <SortTh label="Brand" asc="brand" sort={sort} href={href} />
              <th className={th}>Base</th>
              <th className={th}>Size</th>
              <th className={th}>SKU</th>
              <SortTh label="On hand" asc="qty_asc" desc="qty_desc" right sort={sort} href={href} />
              <th className={`${th} text-right`}>Reorder at</th>
              <SortTh label="Price" asc="price_asc" desc="price_desc" right sort={sort} href={href} />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((r) => {
              const lv = levelOf(r);
              return (
                <tr key={r.sku_id} className="hover:bg-cream/60">
                  <td className={td}>
                    <Link className="font-medium hover:text-brand-600" href={`/admin/stock/${r.sku_id}`}>
                      {r.product}
                    </Link>
                    <div className="text-xs text-stone-500">{r.category}</div>
                  </td>
                  <td className={td}>{r.brand}</td>
                  <td className={td}>{r.base ?? "—"}</td>
                  <td className={td}>{r.label}</td>
                  <td className={`${td} font-mono text-xs`}>{r.code}</td>
                  <td className={`${td} text-right`}>
                    {r.parent ? (
                      <span className="text-xs text-stone-500">from {r.parent}</span>
                    ) : (
                      <span
                        className={`inline-block min-w-10 rounded-full px-2 py-0.5 text-center text-sm font-semibold ${
                          lv === "negative" ? "bg-brand-50 text-brand-700" : lv === "out" ? "bg-stone-100 text-stone-500" : lv === "low" ? "bg-amber-100 text-amber-800" : "text-emerald-700"
                        }`}
                      >
                        {r.qty}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right`}>{r.reorder_level || "—"}</td>
                  <td className={`${td} text-right`}>{kes(r.price)}</td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={8} className={`${td} py-10 text-center text-stone-500`}>
                  Nothing matches these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Column header that sorts by that column; clicking again flips the direction. */
function SortTh({
  label,
  asc: a,
  desc: d,
  right,
  sort,
  href,
}: {
  label: string;
  asc: string;
  desc?: string;
  right?: boolean;
  sort: string;
  href: (over: Record<string, string>) => string;
}) {
  const on = sort === a || sort === d;
  const next = sort === a && d ? d : a;
  return (
    <th className={`${th} ${right ? "text-right" : ""}`}>
      <Link href={href({ sort: next })} className={`inline-flex items-center gap-1 hover:text-brand-600 ${on ? "text-brand-600" : ""}`}>
        {label}
        {on && <span aria-hidden>{sort === d ? "↓" : "↑"}</span>}
      </Link>
    </th>
  );
}

function comparator(sort: string) {
  const byProduct = (a: Row, b: Row) =>
    (a.cat_sort ?? 99) - (b.cat_sort ?? 99) ||
    a.product.localeCompare(b.product) ||
    (a.base_tier ?? 0) - (b.base_tier ?? 0) ||
    a.sku_sort - b.sku_sort;
  const val = (r: Row) => Math.max(0, r.qty) * (r.cost ?? 0);
  switch (sort) {
    case "brand":
      return (a: Row, b: Row) => (a.brand ?? "").localeCompare(b.brand ?? "") || byProduct(a, b);
    case "qty_asc":
      return (a: Row, b: Row) => a.qty - b.qty || byProduct(a, b);
    case "qty_desc":
      return (a: Row, b: Row) => b.qty - a.qty || byProduct(a, b);
    case "price_asc":
      return (a: Row, b: Row) => a.price - b.price || byProduct(a, b);
    case "price_desc":
      return (a: Row, b: Row) => b.price - a.price || byProduct(a, b);
    case "value_desc":
      return (a: Row, b: Row) => val(b) - val(a) || byProduct(a, b);
    default:
      return byProduct;
  }
}
