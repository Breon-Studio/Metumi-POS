import Link from "next/link";
import { notFound } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, Stat, btn, btnGhost, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { todayInNairobi } from "@/lib/dates";
import { ageInvoices, SUPPLIER_PAY_METHODS, supplierSummaries } from "@/server/suppliers";
import { displayPhone } from "@/server/customers";
import { adjustSupplier, paySupplier, removeSupplier, restoreSupplier, updateSupplier } from "../actions";
import { BRAND } from "@brand/brand";

export const metadata = { title: "Supplier" };

const fmt = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" }) : "—");
const KIND: Record<string, string> = { invoice: "Delivery", payment: "Payment", adjustment: "Adjustment" };

export default async function SupplierPage(props: PageProps<"/admin/suppliers/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const [sup] = await db.select().from(s.suppliers).where(eq(s.suppliers.id, id));
  if (!sup) notFound();

  const [summary] = (await supplierSummaries(true)).filter((x) => x.id === id);
  const [ledger, deliveries] = await Promise.all([
    db
      .select({ l: s.supplierLedger, user: s.users.name })
      .from(s.supplierLedger)
      .leftJoin(s.users, eq(s.users.id, s.supplierLedger.userId))
      .where(eq(s.supplierLedger.supplierId, id))
      .orderBy(s.supplierLedger.createdAt, s.supplierLedger.id),
    db.execute(sql`
      select g.id, g.created_at, g.reference, g.total, g.due_date,
             (select count(*) from stock_movements m where m.receipt_id = g.id)::int lines,
             (select coalesce(sum(qty_delta),0) from stock_movements m where m.receipt_id = g.id)::float units
      from goods_receipts g where g.supplier_id = ${id} order by g.created_at desc limit 50`),
  ]);

  const statement = buildStatement(ledger);
  const owed = summary?.owed ?? 0;

  return (
    <>
      <PageHeader
        eyebrow={sup.active ? "Supplier" : "Supplier · removed"}
        title={sup.name}
        sub={
          <>
            {[sup.contactName, displayPhone(sup.phone), sup.email].filter(Boolean).join(" · ") || "No contact details"} · <Link href="/admin/suppliers" className="underline">All suppliers</Link>
          </>
        }
        actions={
          <Link href="/admin/stock/receive" className={btnGhost}>
            Receive a delivery
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={`${BRAND.shortName} owes`} value={<span className={owed > 0 ? "text-brand-700" : ""}>{kes(owed)}</span>} sub={sup.termsDays ? `${sup.termsDays}-day terms` : "Pays on delivery"} />
        <Stat label="Overdue" value={<span className={(summary?.overdue ?? 0) > 0 ? "text-brand-700" : ""}>{kes(summary?.overdue ?? 0)}</span>} sub={summary?.oldestDue && owed > 0 ? `oldest due ${fmt(summary.oldestDue)}` : undefined} />
        <Stat label="Bought, last 30 days" value={kes(summary?.bought30 ?? 0)} sub={`${deliveries.rows.length} deliveries in total`} />
        <Stat label="Paid, last 30 days" value={kes(summary?.paid30 ?? 0)} sub={summary?.lastDelivery ? `last delivery ${fmt(summary.lastDelivery)}` : undefined} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Card title="Statement">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Detail</th>
                    <th className={th}>Due</th>
                    <th className={`${th} text-right`}>Amount</th>
                    <th className={`${th} text-right`}>Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {statement.map(({ l, user, balance, open, overdue }) => {
                    return (
                      <tr key={l.id}>
                        <td className={`${td} whitespace-nowrap`}>{fmt(l.createdAt)}</td>
                        <td className={td}>
                          {KIND[l.kind]}
                          {l.method && ` · ${SUPPLIER_PAY_METHODS[l.method] ?? l.method}`}
                          {l.reference && <span className="font-mono text-xs"> {l.reference}</span>}
                          <div className="text-xs text-stone-500">{[l.kind === "invoice" ? null : l.note, user].filter(Boolean).join(" · ")}</div>
                        </td>
                        <td className={`${td} whitespace-nowrap`}>
                          {open != null ? (
                            open === 0 ? (
                              <span className="text-xs text-emerald-700">Paid</span>
                            ) : (
                              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${overdue ? "bg-brand-50 text-brand-700" : "bg-cream text-stone-600"}`}>
                                {overdue ? "Overdue · " : ""}
                                {fmt(l.dueDate)}
                                {open < l.amount && ` · ${kes(open)} left`}
                              </span>
                            )
                          ) : null}
                        </td>
                        <td className={`${td} whitespace-nowrap text-right ${l.amount < 0 ? "text-emerald-700" : ""}`}>{l.amount < 0 ? `−${kes(-l.amount)}` : kes(l.amount)}</td>
                        <td className={`${td} whitespace-nowrap text-right font-medium`}>{kes(balance)}</td>
                      </tr>
                    );
                  })}
                  {!statement.length && (
                    <tr>
                      <td colSpan={5} className={`${td} text-stone-500`}>
                        No deliveries or payments yet. Deliveries received against this supplier appear here automatically.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Deliveries">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Received</th>
                  <th className={th}>Invoice / note</th>
                  <th className={`${th} text-right`}>Items</th>
                  <th className={`${th} text-right`}>Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(deliveries.rows as { id: number; created_at: string; reference: string | null; total: number; lines: number; units: number }[]).map((d) => (
                  <tr key={d.id}>
                    <td className={td}>{fmt(d.created_at)}</td>
                    <td className={`${td} font-mono text-xs`}>
                      <Link href={`/admin/stock/deliveries/${d.id}`} className="underline hover:text-brand-600">
                        {d.reference ?? `#${d.id}`}
                      </Link>
                    </td>
                    <td className={`${td} text-right`}>
                      {d.lines} line{d.lines === 1 ? "" : "s"} · {d.units} unit{d.units === 1 ? "" : "s"}
                    </td>
                    <td className={`${td} text-right`}>{kes(d.total)}</td>
                  </tr>
                ))}
                {!deliveries.rows.length && (
                  <tr>
                    <td colSpan={4} className={`${td} text-stone-500`}>
                      None yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="space-y-4">
          {sup.active && (
            <Card title="Record a payment">
              <form action={paySupplier} className="space-y-2.5 text-sm">
                <input type="hidden" name="supplierId" value={id} />
                <label className="block">
                  Amount (KES)
                  <input name="amount" type="number" min={1} required defaultValue={Math.max(0, summary?.overdue || owed) || ""} className={`${input} mt-1 w-full text-lg`} />
                </label>
                <select name="method" defaultValue="mpesa" className={`${input} w-full`}>
                  {Object.entries(SUPPLIER_PAY_METHODS).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
                <input name="reference" placeholder="Reference (M-Pesa code, cheque no., bank ref)" className={`${input} w-full`} />
                <label className="block">
                  Paid on
                  <input name="paidOn" type="date" defaultValue={todayInNairobi()} max={todayInNairobi()} className={`${input} mt-1 w-full`} />
                </label>
                <input name="note" placeholder="Note (optional)" className={`${input} w-full`} />
                {sup.paymentDetails && <p className="rounded bg-cream p-2 text-xs text-stone-600">Pay to: {sup.paymentDetails}</p>}
                <button className={`${btn} w-full`}>Record payment</button>
                <p className="text-xs text-stone-500">Payments are applied to the oldest unpaid delivery first.</p>
              </form>
            </Card>
          )}

          <Card title="Details">
            <form action={updateSupplier} className="space-y-2.5 text-sm">
              <input type="hidden" name="id" value={id} />
              <input name="name" required defaultValue={sup.name} className={`${input} w-full`} />
              <input name="contactName" defaultValue={sup.contactName ?? ""} placeholder="Contact person" className={`${input} w-full`} />
              <input name="phone" defaultValue={displayPhone(sup.phone)} placeholder="Phone" className={`${input} w-full`} />
              <input name="email" type="email" defaultValue={sup.email ?? ""} placeholder="Email" className={`${input} w-full`} />
              <input name="address" defaultValue={sup.address ?? ""} placeholder="Address" className={`${input} w-full`} />
              <input name="paymentDetails" defaultValue={sup.paymentDetails ?? ""} placeholder="How to pay: paybill / bank account" className={`${input} w-full`} />
              <label className="flex items-center gap-2">
                Pays in
                <input name="termsDays" type="number" min={0} defaultValue={sup.termsDays} className={`${input} w-20`} />
                days
              </label>
              <textarea name="notes" rows={2} defaultValue={sup.notes ?? ""} placeholder="Notes (rep visits, delivery days, discounts)" className={`${input} w-full`} />
              <button className={`${btn} w-full`}>Save</button>
            </form>
          </Card>

          {sup.active && (
            <Card title="Credit note / adjustment">
              <form action={adjustSupplier} className="space-y-2 text-sm">
                <input type="hidden" name="supplierId" value={id} />
                <p className="text-xs text-stone-500">Returned goods or a price correction: enter a negative amount. Opening balance owed from before: positive.</p>
                <input name="amount" type="number" required placeholder="e.g. -2500 or 45000" className={`${input} w-full`} />
                <input name="note" required minLength={3} placeholder="Reason, e.g. credit note CN-1182" className={`${input} w-full`} />
                <button className={`${btnGhost} w-full`}>Add adjustment</button>
              </form>
            </Card>
          )}

          <Card title={sup.active ? "Remove supplier" : "Restore supplier"}>
            {sup.active ? (
              owed !== 0 ? (
                <p className="text-sm text-stone-600">
                  {sup.name} is still owed {kes(owed)}. Record the payment (or a credit note) first, then you can remove them.
                </p>
              ) : (
                <form action={removeSupplier} className="space-y-2 text-sm">
                  <input type="hidden" name="id" value={id} />
                  <p className="text-xs text-stone-500">
                    {deliveries.rows.length || ledger.length
                      ? "They'll be hidden from lists and the receive page. Past deliveries keep their supplier, and you can restore them later."
                      : "No deliveries or payments yet, so they'll be deleted."}
                  </p>
                  <button className="w-full rounded border-2 border-brand-600 px-3 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:bg-brand-600 hover:text-white">
                    Remove {sup.name}
                  </button>
                </form>
              )
            ) : (
              <form action={restoreSupplier}>
                <input type="hidden" name="id" value={id} />
                <button className={`${btn} w-full`}>Restore supplier</button>
              </form>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

type LedgerEntry = { l: typeof s.supplierLedger.$inferSelect; user: string | null };

/** Newest first, with the running balance and how much of each delivery is still unpaid (oldest paid first). */
function buildStatement(ledger: LedgerEntry[]) {
  const aged = ageInvoices(ledger.map((e) => ({ amount: e.l.amount, due_date: e.l.dueDate, created_at: e.l.createdAt })));
  const now = Date.now();
  let invoiceIdx = 0;
  const rows = ledger.map((e, i) => {
    const balance = ledger.slice(0, i + 1).reduce((a, x) => a + x.l.amount, 0);
    const open = e.l.amount > 0 ? (aged[invoiceIdx++]?.open ?? 0) : null;
    const overdue = open != null && open > 0 && !!e.l.dueDate && e.l.dueDate.getTime() < now;
    return { ...e, balance, open, overdue };
  });
  return rows.reverse();
}
