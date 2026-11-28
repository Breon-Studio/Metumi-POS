import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PageHeader, StatusPill, btnGhost, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { todayInNairobi } from "@/lib/dates";

export const metadata = { title: "Sales" };

type Row = { id: string; number: string; channel: string; status: string; sold_at: string; total: number; cashier: string | null; customer: string | null; methods: string | null; stock_warning: boolean; etims_status: string };

export default async function SalesPage(props: PageProps<"/admin/sales">) {
  const sp = await props.searchParams;
  const today = todayInNairobi();
  const from = typeof sp.from === "string" && sp.from ? sp.from : today;
  const to = typeof sp.to === "string" && sp.to ? sp.to : today;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";

  const rows = (
    await db.execute(sql`
      select s.id, s.number, s.channel, s.status, s.sold_at, s.total, u.name cashier, s.customer_name customer, s.stock_warning, s.etims_status,
             (select string_agg(distinct p.method::text, ', ') from payments p where p.sale_id = s.id) methods
      from sales s left join users u on u.id = s.cashier_id
      where (s.sold_at at time zone 'Africa/Nairobi')::date between ${from}::date and ${to}::date
        and (${q} = '' or s.number ilike ${"%" + q + "%"} or s.customer_name ilike ${"%" + q + "%"} or s.customer_phone ilike ${"%" + q + "%"})
      order by s.sold_at desc limit 500`)
  ).rows as Row[];
  const live = rows.filter((r) => !["voided", "cancelled"].includes(r.status));
  const total = live.reduce((a, r) => a + r.total, 0);

  return (
    <>
      <PageHeader eyebrow="Till & web" title="Sales" sub={`${live.length} sales · ${kes(total)}`} />
      <form className="mb-4 flex flex-wrap gap-2">
        <input type="date" name="from" defaultValue={from} className={input} />
        <input type="date" name="to" defaultValue={to} className={input} />
        <input name="q" defaultValue={q} placeholder="Receipt no., customer or phone" className={`${input} flex-1`} />
        <button className={btnGhost}>Show</button>
      </form>
      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream"><tr><th className={th}>Receipt</th><th className={th}>When</th><th className={th}>Status</th><th className={th}>Paid by</th><th className={th}>KRA</th><th className={th}>Cashier / customer</th><th className={`${th} text-right`}>Total</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-stone-50">
                <td className={td}><Link href={`/admin/sales/${r.id}`} className="font-mono hover:underline">{r.number}</Link>{r.stock_warning && <span title="Sold below zero stock" className="ml-1 text-amber-600">⚠</span>}</td>
                <td className={td}>{new Date(r.sold_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td>
                <td className={td}><StatusPill status={r.status} /></td>
                <td className={td}>{r.methods?.replaceAll("_", " ") ?? "—"}</td>
                <td className={td}>{r.etims_status === "signed" ? <span className="text-emerald-700">✓ signed</span> : r.etims_status === "off" ? <span className="text-stone-400">—</span> : <span className={r.etims_status === "failed" ? "text-brand-700" : "text-amber-700"}>{r.etims_status}</span>}</td>
                <td className={td}>{[r.cashier, r.customer].filter(Boolean).join(" · ")}</td>
                <td className={`${td} text-right font-medium`}>{kes(r.total)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className={`${td} text-center text-stone-500`}>No sales in this period.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
