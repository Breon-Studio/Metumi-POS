import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, StatusPill, btn, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import Link from "next/link";
import { recordOrderPayment, retryEtims, setOrderStatus, voidSaleAction } from "../actions";
import { chartLabel } from "@brand/brand";

export const metadata = { title: "Sale" };


export default async function SaleDetail(props: PageProps<"/admin/sales/[id]">) {
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [row] = await db
    .select({ sale: s.sales, cashier: s.users.name, location: s.locations.name, till: s.terminals.name })
    .from(s.sales)
    .leftJoin(s.users, eq(s.users.id, s.sales.cashierId))
    .leftJoin(s.locations, eq(s.locations.id, s.sales.locationId))
    .leftJoin(s.terminals, eq(s.terminals.id, s.sales.terminalId))
    .where(eq(s.sales.id, id));
  if (!row) notFound();
  const sale = row.sale;
  const lines = await db.select({ l: s.saleLines, code: s.skus.code }).from(s.saleLines).innerJoin(s.skus, eq(s.skus.id, s.saleLines.skuId)).where(eq(s.saleLines.saleId, id));
  const pays = await db.select().from(s.payments).where(eq(s.payments.saleId, id));
  const isWeb = sale.channel === "web";
  const live = !["voided", "cancelled"].includes(sale.status);

  return (
    <>
      <PageHeader eyebrow="Sale"
        title={`${isWeb ? "Web order" : "Receipt"} ${sale.number}`}
        sub={<>{sale.soldAt.toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} · {row.location}{row.till && ` · ${row.till}`}{row.cashier && ` · ${row.cashier}`} · <StatusPill status={sale.status} /></>}
      />
      {sale.stockWarning && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">This sale took stock below zero. Usually stock wasn&apos;t received in the system; check and correct the count.</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Items" className="lg:col-span-2">
          <table className="w-full">
            <thead><tr><th className={th}>Item</th><th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Each</th><th className={`${th} text-right`}>Total</th></tr></thead>
            <tbody className="divide-y">
              {lines.map(({ l, code }) => (
                <tr key={l.id}>
                  <td className={td}>
                    <div className="flex items-center gap-2">
                      {l.colourHex && <span className="h-5 w-5 rounded border" style={{ background: l.colourHex }} />}
                      <span>{l.description}</span>
                    </div>
                    <div className="text-xs text-stone-500">
                      <span className="font-mono">{code}</span>
                      {l.colourName && <> · <span className="font-medium text-charcoal">{l.colourName}</span>{l.colourCode && l.colourChart ? ` (${chartLabel(l.colourChart)} ${l.colourCode})` : ""}</>}
                      {l.formula ? <> · formula {JSON.stringify(l.formula)}</> : null}
                    </div>
                  </td>
                  <td className={`${td} text-right`}>{l.qty}</td>
                  <td className={`${td} text-right`}>{kes(l.unitPrice + l.tintFee)}</td>
                  <td className={`${td} text-right`}>{kes(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 space-y-1 text-right text-sm">
            {sale.discount > 0 && <div>Discount −{kes(sale.discount)}</div>}
            <div className="text-lg font-semibold">Total {kes(sale.total)}</div>
            <div>Paid {kes(sale.paid)}</div>
          </div>
        </Card>

        <div className="space-y-4">
          {(sale.customerName || sale.customerPhone || sale.deliveryAddress || sale.note) && (
            <Card title="Customer">
              <div className="space-y-1 text-sm">
                {sale.customerName && <div>{sale.customerName}</div>}
                {sale.customerPhone && <a className="block underline" href={`tel:${sale.customerPhone}`}>{sale.customerPhone}</a>}
                {sale.customerEmail && <div>{sale.customerEmail}</div>}
                {sale.deliveryAddress && <div className="whitespace-pre-line">{sale.deliveryAddress}</div>}
                {sale.note && <div className="whitespace-pre-line text-stone-600">{sale.note}</div>}
              </div>
            </Card>
          )}
          <Card title="KRA eTIMS">
            {sale.etimsStatus === "signed" && sale.etimsData ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-stone-500">Status</dt>
                <dd className="font-medium text-emerald-700">Signed{sale.etimsData.mode === "test" ? " (test)" : ""}</dd>
                <dt className="text-stone-500">CU invoice</dt>
                <dd className="break-all font-mono text-xs">
                  {sale.etimsData.cuId}/{sale.etimsData.receiptNo}
                </dd>
                <dt className="text-stone-500">Invoice no.</dt>
                <dd className="font-mono text-xs">{sale.etimsData.invoiceNo}</dd>
                <dt className="text-stone-500">Signed</dt>
                <dd>{new Date(sale.etimsData.signedAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</dd>
                {sale.etimsRefund && (
                  <>
                    <dt className="text-stone-500">Credit note</dt>
                    <dd className="font-mono text-xs">
                      {sale.etimsRefund.cuId}/{sale.etimsRefund.receiptNo}
                    </dd>
                  </>
                )}
              </dl>
            ) : sale.etimsStatus === "off" ? (
              <p className="text-sm text-stone-500">{sale.channel === "web" && sale.status !== "fulfilled" ? "Signed when the order is collected or delivered." : "Not sent to eTIMS."}</p>
            ) : (
              <div className="space-y-2 text-sm">
                <p className={sale.etimsStatus === "failed" ? "text-brand-700" : "text-amber-700"}>
                  {sale.etimsStatus === "failed" ? "Rejected by eTIMS" : "Waiting for KRA"}
                  {sale.etimsError && <span className="block text-xs text-stone-500">{sale.etimsError}</span>}
                </p>
                <form action={retryEtims}>
                  <input type="hidden" name="id" value={sale.id} />
                  <button className={btn}>Retry now</button>
                </form>
              </div>
            )}
            {sale.etimsError && sale.etimsStatus === "signed" && <p className="mt-2 text-xs text-brand-700">{sale.etimsError}</p>}
            <Link href={`/receipt/${sale.id}`} className="mt-3 inline-block text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline">
              Print receipt →
            </Link>
          </Card>

          <Card title="Payments">
            <ul className="space-y-1 text-sm">
              {pays.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>{p.method.replace("_", " ")} {p.reference && <span className="font-mono">{p.reference}</span>} <StatusPill status={p.status} /></span>
                  <span>{kes(p.amount)}</span>
                </li>
              ))}
              {!pays.length && <li className="text-stone-500">None yet</li>}
            </ul>
            {isWeb && live && sale.paid < sale.total && (
              <form action={recordOrderPayment} className="mt-3 grid gap-2">
                <input type="hidden" name="id" value={sale.id} />
                <select name="method" className={input}><option value="mpesa_manual">M-Pesa (enter code)</option><option value="cash">Cash</option><option value="card">Card</option></select>
                <input name="amount" type="number" defaultValue={sale.total - sale.paid} className={input} />
                <input name="reference" placeholder="M-Pesa code / card approval" className={input} />
                <button className={btn}>Record payment</button>
              </form>
            )}
          </Card>
          {isWeb && live && (
            <Card title="Order progress">
              <div className="flex flex-wrap gap-2">
                {sale.status === "open" && (
                  <form action={setOrderStatus}><input type="hidden" name="id" value={sale.id} /><input type="hidden" name="status" value="confirmed" /><button className={btn}>Confirm order</button></form>
                )}
                {sale.status !== "fulfilled" && (
                  <form action={setOrderStatus}><input type="hidden" name="id" value={sale.id} /><input type="hidden" name="status" value="fulfilled" /><button className={btn} disabled={sale.paid < sale.total}>Mark collected / delivered</button></form>
                )}
              </div>
            </Card>
          )}
          {live && (
            <Card title={isWeb ? "Cancel order" : "Void sale"}>
              <form action={voidSaleAction} className="grid gap-2">
                <input type="hidden" name="id" value={sale.id} />
                <input name="reason" required minLength={3} placeholder="Reason (required)" className={input} />
                <button className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
                  {isWeb ? "Cancel and return stock" : "Void and return stock"}
                </button>
                <p className="text-xs text-stone-500">Refund any money paid separately (cash back or M-Pesa reversal).</p>
              </form>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
