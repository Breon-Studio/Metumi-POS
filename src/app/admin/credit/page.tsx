import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PageHeader, Stat, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { displayPhone } from "@/server/customers";
import { oldestUnpaidSql } from "@/server/credit-age";
import { BRAND } from "@brand/brand";

export const metadata = { title: "Credit tracker" };

type Row = {
  id: number;
  name: string;
  phone: string | null;
  company: string | null;
  credit_limit: number;
  balance: number;
  oldest_unpaid: string | null;
  last_payment: string | null;
  given_30: number;
  paid_30: number;
};

/** Days since the oldest credit sale that payments haven't covered yet. */
const daysSince = (d: string | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400_000) : null);

export default async function CreditPage() {
  const rows = (
    await db.execute(sql`
      with b as (
        select customer_id, sum(amount)::int balance,
               max(created_at) filter (where amount < 0) last_payment,
               coalesce(sum(amount) filter (where kind='charge' and created_at > now() - interval '30 days'),0)::int given_30,
               coalesce(-sum(amount) filter (where kind='payment' and created_at > now() - interval '30 days'),0)::int paid_30
        from customer_ledger group by customer_id
      )
      select c.id, c.name, c.phone, c.company, c.credit_limit, b.balance, b.last_payment, b.given_30, b.paid_30,
             ${oldestUnpaidSql(sql`c.id`)} oldest_unpaid
      from customers c join b on b.customer_id = c.id
      where b.balance <> 0 or b.given_30 > 0
      order by b.balance desc`)
  ).rows as Row[];

  const owing = rows.filter((r) => r.balance > 0);
  const total = owing.reduce((a, r) => a + r.balance, 0);
  const over = owing.filter((r) => r.credit_limit > 0 && r.balance > r.credit_limit);
  const old = owing.filter((r) => (daysSince(r.oldest_unpaid) ?? 0) > 30);
  const given = rows.reduce((a, r) => a + r.given_30, 0);
  const paid = rows.reduce((a, r) => a + r.paid_30, 0);

  return (
    <>
      <PageHeader eyebrow="Customers" title="Credit tracker" sub="Who owes what, for how long, and how fast it's coming back." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={`Owed to ${BRAND.shortName}`} value={kes(total)} sub={`${owing.length} customers`} />
        <Stat label="Over their limit" value={<span className={over.length ? "text-brand-700" : ""}>{over.length}</span>} />
        <Stat label="Unpaid 30+ days" value={<span className={old.length ? "text-brand-700" : ""}>{old.length}</span>} />
        <Stat label="Last 30 days" value={kes(given - paid)} sub={`${kes(given)} given · ${kes(paid)} paid back`} />
      </div>

      <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream">
            <tr>
              <th className={th}>Customer</th>
              <th className={`${th} text-right`}>Owes</th>
              <th className={`${th} text-right`}>Limit</th>
              <th className={`${th} text-right`}>Unpaid for</th>
              <th className={th}>Last payment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const days = daysSince(r.oldest_unpaid);
              const isOver = r.credit_limit > 0 && r.balance > r.credit_limit;
              return (
                <tr key={r.id} className="hover:bg-cream/60">
                  <td className={td}>
                    <Link href={`/admin/customers/${r.id}`} className="font-medium hover:text-brand-600">
                      {r.name}
                    </Link>
                    <div className="text-xs text-stone-500">{[displayPhone(r.phone), r.company].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className={`${td} text-right font-semibold ${isOver ? "text-brand-700" : ""}`}>{kes(r.balance)}</td>
                  <td className={`${td} text-right`}>{r.credit_limit ? kes(r.credit_limit) : "—"}</td>
                  <td className={`${td} text-right`}>
                    {r.balance > 0 && days != null ? (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${days > 60 ? "bg-brand-50 text-brand-700" : days > 30 ? "bg-amber-100 text-amber-800" : "bg-cream text-stone-600"}`}>
                        {days} day{days === 1 ? "" : "s"}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={td}>{r.last_payment ? new Date(r.last_payment).toLocaleDateString("en-KE", { dateStyle: "medium" }) : "Never"}</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={5} className={`${td} py-10 text-center text-stone-500`}>
                  Nobody owes anything. Switch on credit for a customer under Customers, then choose “On account” at the till.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
