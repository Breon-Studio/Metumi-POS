import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Card, PageHeader, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { confirmManualPayment } from "../sales/actions";

export const metadata = { title: "M-Pesa check" };

type Row = { id: number; sale_id: string; number: string; reference: string; amount: number; created_at: string; cashier: string | null };

export default async function PaymentsPage() {
  const pending = (
    await db.execute(sql`
      select p.id, p.sale_id, s.number, p.reference, p.amount, p.created_at, u.name cashier
      from payments p join sales s on s.id=p.sale_id left join users u on u.id=s.cashier_id
      where p.method='mpesa_manual' and p.status='pending' and s.status not in ('voided','cancelled')
      order by p.created_at desc`)
  ).rows as Row[];
  const unclaimed = (
    await db.execute(sql`
      select e.trans_id, e.amount, e.phone, e.created_at from mpesa_events e
      where e.kind in ('c2b_confirmation','stk_callback') and e.trans_id is not null
        and not exists (select 1 from payments p where p.reference = e.trans_id)
        and e.created_at > now() - interval '7 days'
      order by e.created_at desc limit 100`)
  ).rows as { trans_id: string; amount: number; phone: string | null; created_at: string }[];

  return (
    <>
      <PageHeader eyebrow="Payments" title="M-Pesa check" sub="Match codes typed at the till against what Safaricom reports." />
      <Card title={`Codes typed at the till, not yet matched (${pending.length})`}>
        <p className="mb-3 text-sm text-stone-600">These confirm automatically once the till&apos;s C2B notifications are switched on. Until then, check each code in the M-Pesa business portal or statement, then confirm it here.</p>
        <table className="w-full">
          <thead><tr><th className={th}>Code</th><th className={th}>Receipt</th><th className={th}>When</th><th className={th}>Cashier</th><th className={`${th} text-right`}>Amount</th><th /></tr></thead>
          <tbody className="divide-y">
            {pending.map((r) => (
              <tr key={r.id}>
                <td className={`${td} font-mono`}>{r.reference}</td>
                <td className={td}><Link className="underline" href={`/admin/sales/${r.sale_id}`}>{r.number}</Link></td>
                <td className={td}>{new Date(r.created_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td>
                <td className={td}>{r.cashier}</td>
                <td className={`${td} text-right`}>{kes(r.amount)}</td>
                <td className={`${td} text-right`}>
                  <form action={confirmManualPayment}><input type="hidden" name="id" value={r.id} /><button className="text-sm text-brand-700 underline">Checked: confirm</button></form>
                </td>
              </tr>
            ))}
            {!pending.length && <tr><td colSpan={6} className={`${td} text-stone-500`}>Nothing waiting.</td></tr>}
          </tbody>
        </table>
      </Card>
      <Card title="Money received with no sale attached (7 days)" className="mt-4">
        <table className="w-full">
          <thead><tr><th className={th}>Code</th><th className={th}>Phone</th><th className={th}>When</th><th className={`${th} text-right`}>Amount</th></tr></thead>
          <tbody className="divide-y">
            {unclaimed.map((r) => (
              <tr key={r.trans_id}><td className={`${td} font-mono`}>{r.trans_id}</td><td className={td}>{r.phone}</td><td className={td}>{new Date(r.created_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td><td className={`${td} text-right`}>{kes(r.amount)}</td></tr>
            ))}
            {!unclaimed.length && <tr><td colSpan={4} className={`${td} text-stone-500`}>None.</td></tr>}
          </tbody>
        </table>
      </Card>
    </>
  );
}
