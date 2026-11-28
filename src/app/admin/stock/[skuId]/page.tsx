import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, btn, input, td, th } from "@/components/ui";
import { adjustStock } from "../actions";
import { kes } from "@/lib/units";
import { fmtDay, listBatches } from "@/server/batches";
import { ExpiryChip } from "../ExpiryChip";

export const metadata = { title: "Stock item" };

const REASON: Record<string, string> = {
  opening: "Opening", receive: "Received", sale: "Till sale", sale_void: "Sale voided", web_order: "Web order",
  web_order_cancel: "Web order cancelled", adjustment: "Adjustment", count: "Stock take", transfer_in: "Transfer in",
  transfer_out: "Transfer out", return: "Customer return", damage: "Damaged", expired: "Expired",
};

export default async function SkuStock(props: PageProps<"/admin/stock/[skuId]">) {
  const id = Number((await props.params).skuId);
  if (!Number.isInteger(id)) notFound();
  const [sku] = await db
    .select({ sku: s.skus, product: s.products.name, productId: s.products.id, base: s.productBases.name })
    .from(s.skus)
    .innerJoin(s.products, eq(s.products.id, s.skus.productId))
    .leftJoin(s.productBases, eq(s.productBases.id, s.skus.baseId))
    .where(eq(s.skus.id, id));
  if (!sku) notFound();

  const locations = await db.select().from(s.locations).where(eq(s.locations.active, true));
  const levels = (
    await db.execute(sql`select location_id, qty::float qty from stock_levels where sku_id=${id}`)
  ).rows as { location_id: number; qty: number }[];
  const moves = await db
    .select({ m: s.stockMovements, user: s.users.name, loc: s.locations.code, saleNo: s.sales.number })
    .from(s.stockMovements)
    .leftJoin(s.users, eq(s.users.id, s.stockMovements.userId))
    .leftJoin(s.locations, eq(s.locations.id, s.stockMovements.locationId))
    .leftJoin(s.sales, eq(s.sales.id, s.stockMovements.saleId))
    .where(eq(s.stockMovements.skuId, id))
    .orderBy(desc(s.stockMovements.id))
    .limit(200);
  const batches = await listBatches({ skuId: id });

  return (
    <>
      <PageHeader eyebrow="Stock item"
        title={`${sku.product} · ${sku.sku.label}${sku.base ? ` · ${sku.base}` : ""}`}
        sub={<>SKU <span className="font-mono">{sku.sku.code}</span> · price {kes(sku.sku.price)}{sku.sku.cost != null && <> · cost {kes(sku.sku.cost)}</>} · <Link className="underline" href={`/admin/products/${sku.productId}`}>edit product</Link></>}
      />
      {sku.sku.stockFromSkuId && <p className="mb-4 rounded-lg bg-sky-50 px-4 py-2 text-sm text-sky-800">This SKU sells from another SKU&apos;s stock (break-bulk). Adjust the parent SKU instead.</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="On hand">
          <ul className="space-y-1 text-sm">
            {locations.map((l) => (
              <li key={l.id} className="flex justify-between">
                <span>{l.name}</span>
                <span className="font-semibold">{levels.find((x) => x.location_id === l.id)?.qty ?? 0}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Adjust or count" className="lg:col-span-2">
          <form action={adjustStock} className="grid gap-2 sm:grid-cols-2">
            <input type="hidden" name="skuId" value={id} />
            <select name="locationId" className={input}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <select name="mode" className={input}>
              <option value="count">Set counted quantity (stock take)</option>
              <option value="add">Add</option>
              <option value="remove">Remove</option>
            </select>
            <input name="qty" type="number" step="any" min="0" required placeholder="Quantity" className={input} />
            <select name="reason" className={input}>
              <option value="count">Stock take</option>
              <option value="adjustment">Correction</option>
              <option value="damage">Damaged / leaking</option>
              <option value="return">Customer return</option>
            </select>
            <input name="note" placeholder="Note (optional)" className={`${input} sm:col-span-2`} />
            <button className={`${btn} sm:col-span-2 justify-center`}>Save</button>
          </form>
        </Card>
      </div>
      <Card title={<>Batches <Link href="/admin/stock/expiry" className="ml-2 font-sans text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline">shelf life →</Link></>} className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Batch</th><th className={th}>Received</th><th className={th}>Expiry</th><th className={`${th} text-right`}>In</th><th className={`${th} text-right`}>Sold</th><th className={`${th} text-right`}>Written off</th><th className={`${th} text-right`}>Left</th></tr></thead>
            <tbody className="divide-y">
              {batches.map((b) => (
                <tr key={b.id} className={b.qtyLeft > 0 ? "" : "text-stone-400"}>
                  <td className={td}><Link className="font-mono text-xs underline" href={`/admin/stock/batches/${b.id}`}>{b.batchNo ?? `#${b.id}`}</Link> <span className="text-xs text-stone-500">{b.source !== "receive" ? b.source : b.supplier ?? ""}</span></td>
                  <td className={td}>{fmtDay(b.receivedAt.toISOString().slice(0, 10))}</td>
                  <td className={td}>{fmtDay(b.expiresOn)} {b.qtyLeft > 0 && <ExpiryChip days={b.daysLeft} />}</td>
                  <td className={`${td} text-right`}>{b.qtyIn}</td>
                  <td className={`${td} text-right`}>{b.sold}</td>
                  <td className={`${td} text-right`}>{b.writtenOff || ""}</td>
                  <td className={`${td} text-right font-semibold`}>{b.qtyLeft}</td>
                </tr>
              ))}
              {!batches.length && <tr><td className={td} colSpan={7}>No batches recorded yet. Batch numbers and expiry dates are entered when stock is received.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="History" className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>When</th><th className={th}>What</th><th className={th}>Where</th><th className={`${th} text-right`}>Change</th><th className={`${th} text-right`}>After</th><th className={th}>By / note</th></tr></thead>
            <tbody className="divide-y">
              {moves.map(({ m, user, loc, saleNo }) => (
                <tr key={m.id}>
                  <td className={td}>{m.createdAt.toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td>
                  <td className={td}>{REASON[m.reason] ?? m.reason}{saleNo && <> · <Link className="underline" href={`/admin/sales/${m.saleId}`}>{saleNo}</Link></>}</td>
                  <td className={td}>{loc}</td>
                  <td className={`${td} text-right ${m.qtyDelta < 0 ? "text-red-600" : "text-emerald-700"}`}>{m.qtyDelta > 0 ? "+" : ""}{m.qtyDelta}</td>
                  <td className={`${td} text-right`}>{m.qtyAfter}</td>
                  <td className={`${td} text-stone-500`}>{[user, m.note].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
              {!moves.length && <tr><td className={td} colSpan={6}>No movements yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
