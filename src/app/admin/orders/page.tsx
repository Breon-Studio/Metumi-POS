import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { FilterBar, PageHeader, ShowMore, StatusPill, TableCard, input, pageSize, param, select, td, th, when } from "@/components/ui";
import { kes } from "@/lib/units";
import { normalisePhone } from "@/server/mpesa";
import { displayPhone } from "@/server/customers";
import { BRAND } from "@brand/brand";

export const metadata = { title: "Web orders" };

/** "active" = still to be dealt with; the rest are single statuses */
const SHOW: Record<string, string> = { active: "To deal with", all: "All orders", open: "New", confirmed: "Confirmed", fulfilled: "Collected / delivered", cancelled: "Cancelled" };

type Row = { id: string; number: string; status: string; sold_at: string; total: number; paid: number; customer_name: string; customer_phone: string; delivery_address: string | null; items: number; summary: string | null };

export default async function OrdersPage(props: PageProps<"/admin/orders">) {
  const sp = await props.searchParams;
  const q = param(sp.q);
  // searching looks at every order unless a status is picked
  const show = param(sp.show) in SHOW ? param(sp.show) : q ? "all" : "active";
  const n = pageSize(sp);
  const like = `%${q}%`;
  const phone = normalisePhone(q) ?? "-";
  const result = await db.execute(sql`
    select s.id, s.number, s.status::text status, s.sold_at, s.total, s.paid, s.customer_name, s.customer_phone, s.delivery_address,
           (select count(*)::int from sale_lines l where l.sale_id = s.id) items,
           (select string_agg(l.description, ', ' order by l.id) from sale_lines l where l.sale_id = s.id) summary
    from sales s where s.channel = 'web'
      and (${show} = 'all' or (${show} = 'active' and s.status in ('open', 'confirmed')) or s.status::text = ${show})
      and (${q} = '' or s.number ilike ${like} or s.customer_name ilike ${like} or s.customer_phone in (${q}, ${phone})
           or s.customer_email ilike ${like} or s.delivery_address ilike ${like}
           or exists (select 1 from sale_lines l where l.sale_id = s.id and (l.description ilike ${like} or l.colour_code ilike ${like})))
    order by s.sold_at desc limit ${n + 1}`);
  const rows = (result.rows as Row[]).slice(0, n);
  return (
    <>
      <PageHeader
        eyebrow={BRAND.websiteLabel || "Website"}
        title="Web orders"
        sub={`Orders placed on ${BRAND.websiteLabel || "the website"}. Stock is reserved as soon as an order arrives.`}
      />
      <FilterBar clear={q || param(sp.show) ? "/admin/orders" : undefined}>
        <input name="q" defaultValue={q} placeholder="Order no., customer, phone, address, product or colour" className={`${input} min-w-64 flex-1`} />
        <select name="show" defaultValue={show} className={select} aria-label="Status">
          {Object.entries(SHOW).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </FilterBar>
      <TableCard
        cols={6}
        empty={!rows.length && (q ? "No web orders match." : show === "active" ? "Nothing waiting. New web orders appear here." : "No web orders.")}
        head={
          <>
            <th className={th}>Order</th>
            <th className={th}>Customer</th>
            <th className={th}>Items</th>
            <th className={th}>Status</th>
            <th className={`${th} text-right`}>Total</th>
            <th className={`${th} text-right`}>Paid</th>
          </>
        }
      >
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-stone-50">
            <td className={`${td} whitespace-nowrap`}>
              <Link href={`/admin/sales/${r.id}`} className="font-mono hover:underline">
                {r.number}
              </Link>
              <div className="text-xs text-stone-500">{when(r.sold_at)}</div>
            </td>
            <td className={td}>
              {r.customer_name}
              <div className="text-xs text-stone-500">{[displayPhone(r.customer_phone), r.delivery_address].filter(Boolean).join(" · ")}</div>
            </td>
            <td className={`${td} max-w-xs`}>
              <div className="truncate" title={r.summary ?? ""}>
                {r.summary}
              </div>
              <div className="text-xs text-stone-500">
                {r.items} item{r.items === 1 ? "" : "s"}
              </div>
            </td>
            <td className={td}>
              <StatusPill status={r.status} />
            </td>
            <td className={`${td} text-right`}>{kes(r.total)}</td>
            <td className={`${td} text-right ${r.paid < r.total ? "text-amber-700" : ""}`}>{kes(r.paid)}</td>
          </tr>
        ))}
      </TableCard>
      <ShowMore more={result.rows.length > n} path="/admin/orders" sp={sp} n={n} />
    </>
  );
}
