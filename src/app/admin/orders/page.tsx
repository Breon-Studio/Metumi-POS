import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PageHeader, StatusPill, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { BRAND } from "@brand/brand";

export const metadata = { title: "Web orders" };

type Row = { id: string; number: string; status: string; sold_at: string; total: number; paid: number; customer_name: string; customer_phone: string; items: number };

export default async function OrdersPage(props: PageProps<"/admin/orders">) {
  const sp = await props.searchParams;
  const show = sp.show === "all" ? "all" : "active";
  const rows = (
    await db.execute(sql`
      select s.id, s.number, s.status, s.sold_at, s.total, s.paid, s.customer_name, s.customer_phone,
             (select count(*)::int from sale_lines l where l.sale_id = s.id) items
      from sales s where s.channel = 'web'
        and (${show} = 'all' or s.status in ('open', 'confirmed'))
      order by s.sold_at desc limit 300`)
  ).rows as Row[];
  return (
    <>
      <PageHeader eyebrow={BRAND.websiteLabel || "Website"}
        title="Web orders"
        sub={`Orders placed on ${BRAND.websiteLabel || "the website"}. Stock is reserved as soon as an order arrives.`}
        actions={<Link href={show === "all" ? "/admin/orders" : "/admin/orders?show=all"} className="text-sm underline">{show === "all" ? "Show active only" : "Show all"}</Link>}
      />
      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream"><tr><th className={th}>Order</th><th className={th}>Placed</th><th className={th}>Customer</th><th className={th}>Status</th><th className={`${th} text-right`}>Items</th><th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Paid</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-stone-50">
                <td className={td}><Link href={`/admin/sales/${r.id}`} className="font-mono hover:underline">{r.number}</Link></td>
                <td className={td}>{new Date(r.sold_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td>
                <td className={td}>{r.customer_name}<div className="text-xs text-stone-500">{r.customer_phone}</div></td>
                <td className={td}><StatusPill status={r.status} /></td>
                <td className={`${td} text-right`}>{r.items}</td>
                <td className={`${td} text-right`}>{kes(r.total)}</td>
                <td className={`${td} text-right ${r.paid < r.total ? "text-amber-700" : ""}`}>{kes(r.paid)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className={`${td} text-center text-stone-500`}>No web orders.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
