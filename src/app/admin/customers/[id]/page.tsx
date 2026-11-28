import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, StatusPill, Stat, btn, btnGhost, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { displayPhone } from "@/server/customers";
import { mpesaMode } from "@/server/mpesa";
import { oldestUnpaidSql } from "@/server/credit-age";
import { adjustBalance, updateCustomer } from "../actions";
import { RepaymentForm } from "./RepaymentForm";

export const metadata = { title: "Customer" };

const KIND: Record<string, string> = { charge: "Bought on credit", payment: "Payment", adjustment: "Adjustment" };
const fmtDate = (d: Date | string) => new Date(d).toLocaleString("en-KE", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" });

export default async function CustomerPage(props: PageProps<"/admin/customers/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await props.searchParams;
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, id));
  if (!c) notFound();

  const [ledger, sales, [stats]] = await Promise.all([
    db
      .select({ l: s.customerLedger, saleNo: s.sales.number, user: s.users.name })
      .from(s.customerLedger)
      .leftJoin(s.sales, eq(s.sales.id, s.customerLedger.saleId))
      .leftJoin(s.users, eq(s.users.id, s.customerLedger.userId))
      .where(eq(s.customerLedger.customerId, id))
      .orderBy(desc(s.customerLedger.id))
      .limit(200),
    db
      .select({ id: s.sales.id, number: s.sales.number, soldAt: s.sales.soldAt, total: s.sales.total, status: s.sales.status, channel: s.sales.channel })
      .from(s.sales)
      .where(eq(s.sales.customerId, id))
      .orderBy(desc(s.sales.soldAt))
      .limit(50),
    db.execute(sql`
      select coalesce((select sum(amount) from customer_ledger where customer_id=${id}),0)::int balance,
             coalesce((select sum(total) from sales where customer_id=${id} and status in ('completed','confirmed','fulfilled')),0)::int spent,
             (select count(*) from sales where customer_id=${id} and status in ('completed','confirmed','fulfilled'))::int visits,
             ${oldestUnpaidSql(sql`${id}`)} oldest_unpaid
    `).then((r) => r.rows as { balance: number; spent: number; visits: number; oldest_unpaid: string | null }[]),
  ]);

  // running balance, oldest first
  const oldestFirst = [...ledger].reverse();
  const statement = oldestFirst
    .map((e, i) => ({ ...e, after: oldestFirst.slice(0, i + 1).reduce((a, x) => a + x.l.amount, 0) }))
    .reverse();
  const overLimit = c.creditLimit > 0 && stats.balance > c.creditLimit;

  return (
    <>
      <PageHeader
        eyebrow={c.company ?? "Customer"}
        title={c.name}
        sub={
          <>
            {displayPhone(c.phone) || "No phone"} {c.email && `· ${c.email}`} · <Link href="/admin/customers" className="underline">All customers</Link>
          </>
        }
      />
      {sp.existed && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">A customer with that phone number already exists. Here they are.</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Owes" value={<span className={stats.balance > 0 ? "text-brand-700" : ""}>{kes(stats.balance)}</span>} sub={overLimit ? `Over the ${kes(c.creditLimit)} limit` : c.creditAllowed ? (c.creditLimit ? `Limit ${kes(c.creditLimit)}` : "No limit set") : "Credit not allowed"} />
        <Stat label="Owing since" value={stats.balance > 0 && stats.oldest_unpaid ? new Date(stats.oldest_unpaid).toLocaleDateString("en-KE", { dateStyle: "medium" }) : "—"} />
        <Stat label="Total spent" value={kes(stats.spent)} sub={`${stats.visits} purchases`} />
        <Stat label="Usually pays" value={<span className="text-2xl">{{ cash: "Cash", mpesa: "M-Pesa", card: "Card", credit: "On account" }[c.preferredMethod ?? ""] ?? "—"}</span>} sub={c.mpesaPhone ? `M-Pesa ${displayPhone(c.mpesaPhone)}` : undefined} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <Card title="Credit statement">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Detail</th>
                    <th className={`${th} text-right`}>Amount</th>
                    <th className={`${th} text-right`}>Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {statement.map(({ l, saleNo, user, after }) => (
                    <tr key={l.id}>
                      <td className={`${td} whitespace-nowrap`}>{fmtDate(l.createdAt)}</td>
                      <td className={td}>
                        {KIND[l.kind]}
                        {saleNo && (
                          <>
                            {" · "}
                            <Link className="underline" href={`/admin/sales/${l.saleId}`}>
                              {saleNo}
                            </Link>
                          </>
                        )}
                        {l.method && ` · ${l.method === "mpesa" ? "M-Pesa" : l.method}`}
                        {l.reference && <span className="font-mono text-xs"> {l.reference}</span>}
                        <div className="text-xs text-stone-500">{[l.note, user].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className={`${td} text-right ${l.amount < 0 ? "text-emerald-700" : ""}`}>{l.amount < 0 ? `−${kes(-l.amount)}` : kes(l.amount)}</td>
                      <td className={`${td} text-right font-medium`}>{kes(after)}</td>
                    </tr>
                  ))}
                  {!statement.length && (
                    <tr>
                      <td colSpan={4} className={`${td} text-stone-500`}>
                        No credit activity.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Purchases">
            <table className="w-full">
              <tbody className="divide-y divide-line">
                {sales.map((x) => (
                  <tr key={x.id}>
                    <td className={td}>
                      <Link className="font-mono hover:text-brand-600" href={`/admin/sales/${x.id}`}>
                        {x.number}
                      </Link>
                    </td>
                    <td className={td}>{fmtDate(x.soldAt)}</td>
                    <td className={td}>
                      <StatusPill status={x.status} />
                    </td>
                    <td className={`${td} text-right`}>{kes(x.total)}</td>
                  </tr>
                ))}
                {!sales.length && (
                  <tr>
                    <td className={`${td} text-stone-500`}>No purchases yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Take a payment">
            <RepaymentForm customerId={c.id} balance={stats.balance} mpesaPhone={displayPhone(c.mpesaPhone ?? c.phone)} mpesaReady={mpesaMode() !== "off"} />
          </Card>

          <Card title="Details & credit">
            <form action={updateCustomer} className="space-y-2.5 text-sm">
              <input type="hidden" name="id" value={c.id} />
              <input name="name" defaultValue={c.name} required className={`${input} w-full`} />
              <input name="phone" defaultValue={displayPhone(c.phone)} placeholder="Phone" className={`${input} w-full`} />
              <input name="mpesaPhone" defaultValue={displayPhone(c.mpesaPhone)} placeholder="M-Pesa number (if different)" className={`${input} w-full`} />
              <input name="company" defaultValue={c.company ?? ""} placeholder="Company / site" className={`${input} w-full`} />
              <input name="kraPin" defaultValue={c.kraPin ?? ""} placeholder="KRA PIN (printed on their tax invoices)" className={`${input} w-full font-mono uppercase`} />
              <input name="email" type="email" defaultValue={c.email ?? ""} placeholder="Email" className={`${input} w-full`} />
              <select name="preferredMethod" defaultValue={c.preferredMethod ?? ""} className={`${input} w-full`}>
                <option value="">Usual payment: not known</option>
                <option value="cash">Usually pays cash</option>
                <option value="mpesa">Usually pays M-Pesa</option>
                <option value="card">Usually pays card</option>
                <option value="credit">Usually buys on account</option>
              </select>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="creditAllowed" defaultChecked={c.creditAllowed} /> Allow buying on credit
              </label>
              <label className="block">
                Credit limit (KES, 0 = no limit)
                <input name="creditLimit" type="number" min={0} defaultValue={c.creditLimit} className={`${input} mt-1 w-full`} />
              </label>
              <textarea name="notes" defaultValue={c.notes ?? ""} rows={2} placeholder="Notes (site, terms, who can collect…)" className={`${input} w-full`} />
              <label className="flex items-center gap-2">
                <input type="checkbox" name="active" defaultChecked={c.active} /> Active
              </label>
              <button className={`${btn} w-full`}>Save</button>
            </form>
          </Card>

          <Card title="Adjust balance">
            <form action={adjustBalance} className="space-y-2 text-sm">
              <input type="hidden" name="customerId" value={c.id} />
              <p className="text-xs text-stone-500">For an opening balance from the old credit book, or a correction. Positive means they owe more.</p>
              <input name="amount" type="number" required placeholder="e.g. 4500 or -500" className={`${input} w-full`} />
              <input name="note" required minLength={3} placeholder="Reason" className={`${input} w-full`} />
              <button className={`${btnGhost} w-full`}>Add adjustment</button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
