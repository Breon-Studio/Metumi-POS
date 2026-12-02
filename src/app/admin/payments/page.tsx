import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Card, FilterBar, PageHeader, ShowMore, StatusPill, TableCard, input, pageSize, param, select, td, th, when } from "@/components/ui";
import { kes } from "@/lib/units";
import { normalisePhone } from "@/server/mpesa";
import { displayPhone } from "@/server/customers";
import { confirmManualPayment } from "../sales/actions";

export const metadata = { title: "Payments" };

const METHOD: Record<string, string> = { cash: "Cash", mpesa_stk: "M-Pesa prompt", mpesa_manual: "M-Pesa till code", card: "Card", credit: "On account" };
const STATUS = ["confirmed", "pending", "failed", "cancelled"];

type Pending = { id: number; sale_id: string; number: string; reference: string; amount: number; created_at: string; cashier: string | null };
type Row = { id: number; created_at: string; method: string; status: string; amount: number; tendered: number | null; reference: string | null; phone: string | null; sale_id: string; number: string; customer: string | null; cashier: string | null };

export default async function PaymentsPage(props: PageProps<"/admin/payments">) {
  const sp = await props.searchParams;
  const q = param(sp.q), method = param(sp.method), status = param(sp.status), from = param(sp.from), to = param(sp.to);
  const methodOk = method in METHOD ? method : "";
  const statusOk = STATUS.includes(status) ? status : "";
  const n = pageSize(sp);
  const like = `%${q}%`;
  const phone = normalisePhone(q) ?? "-";
  const amount = /^\d{1,9}$/.test(q.replace(/,/g, "")) ? Number(q.replace(/,/g, "")) : -1;

  const where = sql`
    (${methodOk} = '' or p.method::text = ${methodOk})
    and (${statusOk} = '' or p.status::text = ${statusOk})
    and (${from} = '' or (p.created_at at time zone 'Africa/Nairobi')::date >= ${from || "1970-01-01"}::date)
    and (${to} = '' or (p.created_at at time zone 'Africa/Nairobi')::date <= ${to || "1970-01-01"}::date)
    and (${q} = '' or p.reference ilike ${like} or p.phone in (${q}, ${phone}) or s.number ilike ${like}
         or s.customer_name ilike ${like} or p.amount = ${amount})`;

  const [pending, unclaimed, rows, totals] = await Promise.all([
    db.execute(sql`
      select p.id, p.sale_id, s.number, p.reference, p.amount, p.created_at, u.name cashier
      from payments p join sales s on s.id=p.sale_id left join users u on u.id=s.cashier_id
      where p.method='mpesa_manual' and p.status='pending' and s.status not in ('voided','cancelled')
      order by p.created_at desc`),
    // M-Pesa money with no sale attached: the last 7 days, or any date when searching for a code
    db.execute(sql`
      select e.trans_id, e.amount, e.phone, e.created_at from mpesa_events e
      where e.kind in ('c2b_confirmation','stk_callback') and e.trans_id is not null
        and not exists (select 1 from payments p where p.reference = e.trans_id)
        and (${q} = '' and e.created_at > now() - interval '7 days' or ${q} <> '' and (e.trans_id ilike ${like} or e.phone = ${phone}))
      order by e.created_at desc limit 100`),
    db.execute(sql`
      select p.id, p.created_at, p.method::text method, p.status::text status, p.amount, p.tendered, p.reference, p.phone,
             s.id sale_id, s.number, s.customer_name customer, u.name cashier
      from payments p join sales s on s.id = p.sale_id left join users u on u.id = s.cashier_id
      where ${where}
      order by p.created_at desc, p.id desc limit ${n + 1}`),
    db.execute(sql`
      select p.method::text method, count(*)::int count, sum(p.amount)::int total
      from payments p join sales s on s.id = p.sale_id
      where ${where} and p.status = 'confirmed' and s.status not in ('voided', 'cancelled')
      group by p.method order by total desc`),
  ]);
  const waiting = pending.rows as Pending[];
  const loose = unclaimed.rows as { trans_id: string; amount: number; phone: string | null; created_at: string }[];
  const list = (rows.rows as Row[]).slice(0, n);
  const byMethod = totals.rows as { method: string; count: number; total: number }[];
  const filtered = !!(q || methodOk || statusOk || from || to);

  return (
    <>
      <PageHeader eyebrow="Money" title="Payments" sub="Every payment taken at the till and on web orders. Find one by M-Pesa code, phone number, receipt number or amount." />

      {(waiting.length > 0 || loose.length > 0) && (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          {waiting.length > 0 && (
            <Card title={`M-Pesa codes to check (${waiting.length})`}>
              <p className="mb-3 text-sm text-stone-600">Typed at the till and not yet matched. Check each code in the M-Pesa business portal or statement, then confirm it. They confirm automatically once C2B notifications are switched on.</p>
              <table className="w-full">
                <tbody className="divide-y">
                  {waiting.map((r) => (
                    <tr key={r.id}>
                      <td className={`${td} font-mono`}>{r.reference}</td>
                      <td className={td}>
                        <Link className="underline" href={`/admin/sales/${r.sale_id}`}>
                          {r.number}
                        </Link>
                        <div className="text-xs text-stone-500">{[when(r.created_at), r.cashier].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className={`${td} whitespace-nowrap text-right`}>{kes(r.amount)}</td>
                      <td className={`${td} whitespace-nowrap text-right`}>
                        <form action={confirmManualPayment}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="text-sm text-brand-700 underline">Checked: confirm</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {loose.length > 0 && (
            <Card title={q ? "M-Pesa money with no sale attached" : "M-Pesa money with no sale attached (7 days)"}>
              <table className="w-full">
                <tbody className="divide-y">
                  {loose.map((r) => (
                    <tr key={r.trans_id}>
                      <td className={`${td} font-mono`}>{r.trans_id}</td>
                      <td className={td}>
                        {displayPhone(r.phone)}
                        <div className="text-xs text-stone-500">{when(r.created_at)}</div>
                      </td>
                      <td className={`${td} text-right`}>{kes(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}

      {byMethod.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {byMethod.map((m) => (
            <Link
              key={m.method}
              href={`/admin/payments?${new URLSearchParams({ ...(q && { q }), ...(from && { from }), ...(to && { to }), method: m.method })}`}
              className={`rounded-lg border bg-white px-4 py-2 shadow-card hover:border-brand-600 ${methodOk === m.method ? "border-brand-600" : "border-line"}`}
            >
              <div className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-stone-500">{METHOD[m.method] ?? m.method}</div>
              <div className="font-serif text-xl">{kes(m.total)}</div>
              <div className="text-xs text-stone-500">{m.count} payment{m.count === 1 ? "" : "s"}</div>
            </Link>
          ))}
        </div>
      )}

      <FilterBar clear={filtered ? "/admin/payments" : undefined}>
        <input name="q" defaultValue={q} placeholder="M-Pesa code, phone, receipt no., customer or amount" className={`${input} min-w-56 flex-1`} />
        <select name="method" defaultValue={methodOk} className={select} aria-label="Method">
          <option value="">Any method</option>
          {Object.entries(METHOD).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={statusOk} className={select} aria-label="Status">
          <option value="">Any status</option>
          {STATUS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <input type="date" name="from" defaultValue={from} aria-label="From" className={input} />
        <input type="date" name="to" defaultValue={to} aria-label="To" className={input} />
      </FilterBar>
      <TableCard
        cols={6}
        empty={!list.length && (filtered ? "No payments match." : "No payments yet.")}
        head={
          <>
            <th className={th}>When</th>
            <th className={th}>Method</th>
            <th className={th}>Code / phone</th>
            <th className={th}>Receipt</th>
            <th className={th}>Status</th>
            <th className={`${th} text-right`}>Amount</th>
          </>
        }
      >
        {list.map((r) => (
          <tr key={r.id} className="hover:bg-stone-50">
            <td className={`${td} whitespace-nowrap`}>
              {when(r.created_at)}
              {r.cashier && <div className="text-xs text-stone-500">{r.cashier}</div>}
            </td>
            <td className={td}>{METHOD[r.method] ?? r.method}</td>
            <td className={td}>
              {r.reference ? <span className="font-mono">{r.reference}</span> : <span className="text-stone-400">—</span>}
              {r.phone && <div className="text-xs text-stone-500">{displayPhone(r.phone)}</div>}
            </td>
            <td className={td}>
              <Link href={`/admin/sales/${r.sale_id}`} className="font-mono hover:underline">
                {r.number}
              </Link>
              {r.customer && <div className="text-xs text-stone-500">{r.customer}</div>}
            </td>
            <td className={td}>
              <StatusPill status={r.status} />
            </td>
            <td className={`${td} text-right font-medium`}>
              {kes(r.amount)}
              {r.method === "cash" && r.tendered != null && r.tendered > r.amount && <div className="text-xs font-normal text-stone-500">gave {kes(r.tendered)}</div>}
            </td>
          </tr>
        ))}
      </TableCard>
      <ShowMore more={rows.rows.length > n} path="/admin/payments" sp={sp} n={n} />
    </>
  );
}
