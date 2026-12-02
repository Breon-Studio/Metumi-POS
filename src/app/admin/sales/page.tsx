import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { FilterBar, PageHeader, ShowMore, StatusPill, TableCard, input, pageSize, param, select, td, th, when } from "@/components/ui";
import { kes } from "@/lib/units";
import { todayInNairobi } from "@/lib/dates";
import { normalisePhone } from "@/server/mpesa";

export const metadata = { title: "Sales" };

const STATUSES = ["completed", "pending_payment", "open", "confirmed", "fulfilled", "cancelled", "voided"];
const METHODS: Record<string, string> = { cash: "Cash", mpesa_stk: "M-Pesa prompt", mpesa_manual: "M-Pesa till code", card: "Card", credit: "On account" };

type Row = { id: string; number: string; channel: string; status: string; sold_at: string; total: number; cashier: string | null; customer: string | null; till: string | null; methods: string | null; stock_warning: boolean; etims_status: string };

export default async function SalesPage(props: PageProps<"/admin/sales">) {
  const sp = await props.searchParams;
  const today = todayInNairobi();
  const q = param(sp.q);
  // a search looks through all dates unless a range is chosen; plain browsing starts at today
  const rawFrom = param(sp.from), rawTo = param(sp.to);
  const from = rawFrom || rawTo || q ? rawFrom : today;
  const to = rawFrom || rawTo || q ? rawTo : today;
  const status = STATUSES.includes(param(sp.status)) ? param(sp.status) : "";
  const channel = ["pos", "web"].includes(param(sp.channel)) ? param(sp.channel) : "";
  const method = param(sp.method) in METHODS ? param(sp.method) : "";
  const cashier = Number(param(sp.cashier)) || 0;
  const till = Number(param(sp.till)) || 0;
  const n = pageSize(sp);
  const like = `%${q}%`;
  const phone = normalisePhone(q) ?? "-";
  const num = /^\d{1,9}$/.test(q) ? Number(q) : -1;

  const where = sql`
    (${from} = '' or (s.sold_at at time zone 'Africa/Nairobi')::date >= ${from || "1970-01-01"}::date)
    and (${to} = '' or (s.sold_at at time zone 'Africa/Nairobi')::date <= ${to || "1970-01-01"}::date)
    and (${status} = '' or s.status::text = ${status})
    and (${channel} = '' or s.channel::text = ${channel})
    and (${cashier} = 0 or s.cashier_id = ${cashier})
    and (${till} = 0 or s.terminal_id = ${till})
    and (${method} = '' or exists (select 1 from payments p where p.sale_id = s.id and p.method::text = ${method}))
    and (${q} = '' or s.number ilike ${like} or s.customer_name ilike ${like} or s.customer_phone in (${q}, ${phone})
         or s.etims_invoice_no = ${num}
         or exists (select 1 from payments p where p.sale_id = s.id and (p.reference ilike ${like} or p.phone = ${phone}))
         or exists (select 1 from sale_lines l where l.sale_id = s.id and (l.description ilike ${like} or l.colour_code ilike ${like} or l.colour_name ilike ${like})))`;

  const [result, sums, people, tills] = await Promise.all([
    db.execute(sql`
      select s.id, s.number, s.channel::text channel, s.status::text status, s.sold_at, s.total, u.name cashier, s.customer_name customer, t.code till,
             s.stock_warning, s.etims_status,
             (select string_agg(distinct p.method::text, ', ') from payments p where p.sale_id = s.id) methods
      from sales s left join users u on u.id = s.cashier_id left join terminals t on t.id = s.terminal_id
      where ${where}
      order by s.sold_at desc limit ${n + 1}`),
    db.execute(sql`
      select count(*)::int count, coalesce(sum(s.total), 0)::int total from sales s
      where ${where} and s.status not in ('voided', 'cancelled')`),
    db.execute(sql`select id, name from users order by active desc, name`),
    db.execute(sql`select id, code, name from terminals order by code`),
  ]);
  const rows = (result.rows as Row[]).slice(0, n);
  const sum = sums.rows[0] as { count: number; total: number };
  const filtered = !!(q || status || channel || method || cashier || till || rawFrom || rawTo);

  return (
    <>
      <PageHeader
        eyebrow="Till & web"
        title="Sales"
        sub={`${sum.count} sale${sum.count === 1 ? "" : "s"} · ${kes(sum.total)}${from || to ? ` · ${from === to ? from : `${from || "start"} to ${to || "today"}`}` : " · all dates"}`}
      />
      <FilterBar clear={filtered ? "/admin/sales" : undefined}>
        <input name="q" defaultValue={q} placeholder="Receipt, customer, phone, M-Pesa code, product or colour" className={`${input} min-w-64 flex-1`} />
        <input type="date" name="from" defaultValue={rawFrom} aria-label="From" title="From (empty: today, or all dates when searching)" className={input} />
        <input type="date" name="to" defaultValue={rawTo} aria-label="To" className={input} />
        <select name="status" defaultValue={status} className={select} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((x) => (
            <option key={x} value={x}>
              {x.replace("_", " ")}
            </option>
          ))}
        </select>
        <select name="method" defaultValue={method} className={select} aria-label="Paid by">
          <option value="">Any payment</option>
          {Object.entries(METHODS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select name="channel" defaultValue={channel} className={select} aria-label="Channel">
          <option value="">Till & web</option>
          <option value="pos">Till only</option>
          <option value="web">Web only</option>
        </select>
        <select name="cashier" defaultValue={cashier || ""} className={select} aria-label="Cashier">
          <option value="">Any cashier</option>
          {(people.rows as { id: number; name: string }[]).map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        {tills.rows.length > 1 && (
          <select name="till" defaultValue={till || ""} className={select} aria-label="Till">
            <option value="">Any till</option>
            {(tills.rows as { id: number; code: string; name: string }[]).map((x) => (
              <option key={x.id} value={x.id}>
                {x.code} · {x.name}
              </option>
            ))}
          </select>
        )}
      </FilterBar>
      <TableCard
        cols={7}
        empty={!rows.length && (filtered ? "No sales match." : "No sales today yet.")}
        head={
          <>
            <th className={th}>Receipt</th>
            <th className={th}>When</th>
            <th className={th}>Status</th>
            <th className={th}>Paid by</th>
            <th className={th}>KRA</th>
            <th className={th}>Cashier / customer</th>
            <th className={`${th} text-right`}>Total</th>
          </>
        }
      >
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-stone-50">
            <td className={td}>
              <Link href={`/admin/sales/${r.id}`} className="font-mono hover:underline">
                {r.number}
              </Link>
              {r.stock_warning && (
                <span title="Sold below zero stock" className="ml-1 text-amber-600">
                  ⚠
                </span>
              )}
              {r.channel === "web" && <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[0.62rem] font-semibold uppercase text-sky-800">web</span>}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              {when(r.sold_at)}
              {r.till && <div className="text-xs text-stone-500">{r.till}</div>}
            </td>
            <td className={td}>
              <StatusPill status={r.status} />
            </td>
            <td className={td}>{r.methods ? r.methods.split(", ").map((m) => METHODS[m] ?? m).join(", ") : "—"}</td>
            <td className={td}>
              {r.etims_status === "signed" ? (
                <span className="text-emerald-700">✓ signed</span>
              ) : r.etims_status === "off" ? (
                <span className="text-stone-400">—</span>
              ) : (
                <span className={r.etims_status === "failed" ? "text-brand-700" : "text-amber-700"}>{r.etims_status}</span>
              )}
            </td>
            <td className={td}>{[r.cashier, r.customer].filter(Boolean).join(" · ")}</td>
            <td className={`${td} text-right font-medium`}>{kes(r.total)}</td>
          </tr>
        ))}
      </TableCard>
      <ShowMore more={result.rows.length > n} path="/admin/sales" sp={sp} n={n} />
    </>
  );
}
