import { asc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { btn, input } from "@/components/ui";

type P = typeof s.products.$inferSelect;

export async function ProductForm({ product, action }: { product?: P; action: (fd: FormData) => Promise<void> }) {
  const [brands, cats, charts] = await Promise.all([
    db.select().from(s.brands).orderBy(asc(s.brands.name)),
    db.select().from(s.categories).orderBy(asc(s.categories.sortOrder)),
    db.select().from(s.colourCharts),
  ]);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      {product && <input type="hidden" name="id" value={product.id} />}
      <label className="text-sm sm:col-span-2">Name<input name="name" required defaultValue={product?.name} className={`${input} mt-1 w-full`} /></label>
      <label className="text-sm">Brand
        <select name="brandId" defaultValue={product?.brandId ?? ""} className={`${input} mt-1 w-full`}><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.displayName ?? b.name}</option>)}</select>
      </label>
      <label className="text-sm">Category
        <select name="categoryId" defaultValue={product?.categoryId ?? ""} className={`${input} mt-1 w-full`}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </label>
      <label className="text-sm">Colour
        <select name="tintMode" defaultValue={product?.tintMode ?? "none"} className={`${input} mt-1 w-full`}>
          <option value="none">No colour choice</option>
          <option value="tint">Tinted from base(s) to a chart colour</option>
          <option value="fixed">Fixed ready-mixed colours</option>
        </select>
      </label>
      <label className="text-sm">Colour chart
        <select name="chartId" defaultValue={product?.chartId ?? ""} className={`${input} mt-1 w-full`}><option value="">Brand default</option>{charts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </label>
      <label className="text-sm sm:col-span-2">Description (shown on the website)<textarea name="description" rows={3} defaultValue={product?.description} className={`${input} mt-1 w-full`} /></label>
      <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
        <label><input type="checkbox" name="active" defaultChecked={product?.active ?? true} /> Active</label>
        <label><input type="checkbox" name="webVisible" defaultChecked={product?.webVisible ?? true} /> Show on website</label>
        <label><input type="checkbox" name="featured" defaultChecked={product?.featured ?? false} /> Featured</label>
      </div>
      <div><button className={btn}>{product ? "Save product" : "Create product"}</button></div>
    </form>
  );
}
