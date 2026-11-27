import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, btn, btnGhost, input, th } from "@/components/ui";
import { ProductForm } from "../ProductForm";
import { addBase, addSize, setSizePrice, updateBase, updateProduct, updateSku } from "../actions";

export default async function ProductPage(props: PageProps<"/admin/products/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const [product] = await db.select().from(s.products).where(eq(s.products.id, id));
  if (!product) notFound();
  const bases = await db.select().from(s.productBases).where(eq(s.productBases.productId, id)).orderBy(asc(s.productBases.tier));
  const skus = (
    await db.execute(sql`
      select k.*, coalesce((select sum(qty) from stock_levels l where l.sku_id=k.id),0)::float on_hand
      from skus k where k.product_id=${id} order by k.base_id nulls first, k.sort_order, k.id`)
  ).rows as Record<string, unknown>[];
  const labels = [...new Set(skus.map((k) => String(k.label)))];
  const baseName = (bid: unknown) => bases.find((b) => b.id === bid)?.name ?? "—";

  return (
    <>
      <PageHeader eyebrow="Catalogue" title={product.name} sub={<Link href="/admin/products" className="underline">All products</Link>} />
      <div className="space-y-4">
        <Card title="Details"><ProductForm product={product} action={updateProduct} /></Card>

        {product.tintMode === "tint" && (
          <Card title="Tint bases">
            <p className="mb-3 text-sm text-stone-600">
              Name bases exactly as the manufacturer does (e.g. Brilliant White, Pastel, Accent, Deep) so tint formulas match.
              Tier orders them light → deep. &quot;Sell untinted&quot; means the base can go out as plain white.
            </p>
            <div className="space-y-2">
              {bases.map((b) => (
                <form key={b.id} action={updateBase} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={b.id} /><input type="hidden" name="productId" value={id} />
                  <input name="name" defaultValue={b.name} className={input} />
                  <label className="text-sm">Tier <input name="tier" type="number" defaultValue={b.tier} className={`${input} w-16`} /></label>
                  <label className="text-sm"><input type="checkbox" name="sellUntinted" defaultChecked={b.sellUntinted} /> Sell untinted</label>
                  <button className={btnGhost}>Save</button>
                </form>
              ))}
            </div>
            <form action={addBase} className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
              <input type="hidden" name="productId" value={id} />
              <input name="name" required placeholder="New base, e.g. Deep" className={input} />
              <label className="text-sm"><input type="checkbox" name="sellUntinted" /> Sell untinted</label>
              <button className={btn}>Add base (copies sizes)</button>
            </form>
          </Card>
        )}

        <Card title="Sizes, prices and stock settings">
          {bases.length > 1 && (
            <div className="mb-4 flex flex-wrap gap-3 rounded-lg bg-stone-50 p-3">
              <span className="text-sm text-stone-600">Same price for every base:</span>
              {labels.map((l) => (
                <form key={l} action={setSizePrice} className="flex items-center gap-1">
                  <input type="hidden" name="productId" value={id} /><input type="hidden" name="label" value={l} />
                  <span className="text-sm">{l}</span><input name="price" type="number" className={`${input} w-24`} placeholder="KES" /><button className="text-sm underline">set</button>
                </form>
              ))}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Base</th><th className={th}>Size</th><th className={th}>Price</th><th className={th}>Tint fee</th><th className={th}>Cost</th><th className={th}>Barcode</th><th className={th}>Reorder at</th><th className={th}>On hand</th><th className={th}>Web</th><th className={th}>Active</th><th /></tr></thead>
              <tbody className="divide-y">
                {skus.map((k) => (
                  <tr key={String(k.id)} className={k.active ? "" : "opacity-50"}>
                    <td className="py-1 pr-2">{baseName(k.base_id)}<div className="font-mono text-[10px] text-stone-500">{String(k.code)}</div></td>
                    <td colSpan={9} className="py-1">
                      <form action={updateSku} id={`sku-${k.id}`} className="grid grid-cols-[5rem_6rem_5rem_6rem_9rem_5rem_4rem_2rem_2rem_auto] items-center gap-1">
                        <input type="hidden" name="id" value={String(k.id)} />
                        <input name="label" defaultValue={String(k.label)} className={`${input} px-2`} />
                        <input name="price" type="number" defaultValue={Number(k.price)} className={`${input} px-2`} />
                        <input name="tintFee" type="number" defaultValue={Number(k.tint_fee)} className={`${input} px-2`} />
                        <input name="cost" type="number" defaultValue={k.cost == null ? "" : Number(k.cost)} className={`${input} px-2`} />
                        <input name="barcode" defaultValue={(k.barcode as string) ?? ""} className={`${input} px-2`} />
                        <input name="reorderLevel" type="number" step="any" defaultValue={Number(k.reorder_level)} className={`${input} px-2`} />
                        <Link href={`/admin/stock/${k.id}`} className="text-center underline">{Number(k.on_hand)}</Link>
                        <input type="checkbox" name="webVisible" defaultChecked={Boolean(k.web_visible)} />
                        <input type="checkbox" name="active" defaultChecked={Boolean(k.active)} />
                        <button className="text-brand-700 underline">save</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form action={addSize} className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
            <input type="hidden" name="productId" value={id} />
            <input name="label" required placeholder='Size, e.g. 20L, 4L, 2"' className={`${input} w-40`} />
            <input name="price" type="number" required placeholder="Price KES" className={`${input} w-32`} />
            {product.tintMode === "tint" && <input name="tintFee" type="number" placeholder="Tint fee" className={`${input} w-28`} />}
            <button className={btn}>Add size{bases.length > 1 ? ` (all ${bases.length} bases)` : ""}</button>
          </form>
        </Card>
      </div>
    </>
  );
}
