import { sql } from "drizzle-orm";
import { db } from "@/db";
import { apiUser } from "@/server/auth";
import { BRAND } from "@brand/brand";

const csv = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Stock sheet for counting or for the accountant. */
export async function GET() {
  const u = await apiUser(["admin", "manager"]);
  if (u instanceof Response) return u;
  const rows = (
    await db.execute(sql`
      select k.code sku, k.barcode, coalesce(br.display_name, br.name) brand, p.name product, b.name base, k.label size, c.name category,
             coalesce(sum(l.qty),0)::float on_hand, k.reorder_level::float reorder_level, k.cost, k.price
      from skus k join products p on p.id=k.product_id
      left join brands br on br.id=p.brand_id left join categories c on c.id=p.category_id
      left join product_bases b on b.id=k.base_id left join stock_levels l on l.sku_id=k.id
      where k.active and p.active and k.stock_from_sku_id is null
      group by k.id, br.name, br.display_name, p.name, b.name, c.name, c.sort_order
      order by c.sort_order, p.name, b.name nulls first, k.sort_order`)
  ).rows as Record<string, unknown>[];
  const head = ["sku", "barcode", "brand", "product", "base", "size", "category", "on_hand", "reorder_level", "cost", "price"];
  const body = [head.join(","), ...rows.map((r) => head.map((h) => csv(r[h])).join(","))].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${BRAND.filePrefix}-stock-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
