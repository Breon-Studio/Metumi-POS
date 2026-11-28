import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Card, PageHeader, btn, btnGhost, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { displayPhone } from "@/server/customers";
import { addCustomer } from "./actions";

export const metadata = { title: "Customers" };

type Row = {
  id: number;
  name: string;
  phone: string | null;
  company: string | null;
  preferred_method: string | null;
  credit_allowed: boolean;
  credit_limit: number;
  balance: number;
  last_purchase_at: string | null;
  spent: number;
  visits: number;
  active: boolean;
};

const METHOD: Record<string, string> = { cash: "Cash", mpesa: "M-Pesa", card: "Card", credit: "On account" };
const SHOW = [
  ["all", "All"],
  ["regular", "Regulars"],
  ["credit", "Credit customers"],
  ["owing", "Owing money"],
] as const;

export default async function CustomersPage(props: PageProps<"/admin/customers">) {
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const show = SHOW.some(([v]) => v === sp.show) ? String(sp.show) : "all";
  const like = `%${q}%`;
  const digits = q.replace(/\D/g, "").replace(/^0/, "");

  const rows = (
    await db.execute(sql`
      select c.id, c.name, c.phone, c.company, c.preferred_method, c.credit_allowed, c.credit_limit, c.last_purchase_at, c.active,
             coalesce((select sum(amount) from customer_ledger l where l.customer_id = c.id), 0)::int balance,
             coalesce((select sum(total) from sales s where s.customer_id = c.id and s.status in ('completed','confirmed','fulfilled')), 0)::int spent,
             (select count(*) from sales s where s.customer_id = c.id and s.status in ('completed','confirmed','fulfilled'))::int visits
      from customers c
      where (${q} = '' or c.name ilike ${like} or c.company ilike ${like} or (${digits} <> '' and c.phone like ${"%" + digits + "%"}))
      order by c.last_purchase_at desc nulls last, c.name
      limit 500`)
  ).rows as Row[];

  const shown = rows.filter((r) =>
    show === "credit" ? r.credit_allowed : show === "owing" ? r.balance > 0 : show === "regular" ? r.visits >= 3 : true,
  );

  return (
    <>
      <PageHeader eyebrow="Customers" title="Customers" sub={`${rows.length} customers · regulars, contractors and credit accounts`} />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div>
          <form className="mb-3 flex gap-2">
            <input type="hidden" name="show" value={show} />
            <input name="q" defaultValue={q} placeholder="Search name, company or phone" className={`${input} flex-1`} />
            <button className={btnGhost}>Search</button>
          </form>
          <div className="mb-4 flex flex-wrap gap-2">
            {SHOW.map(([v, label]) => (
              <Link
                key={v}
                href={`/admin/customers?show=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${
                  show === v ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600 hover:text-brand-600"
                }`}
              >
                {label}
              </Link>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
            <table className="w-full">
              <thead className="border-b border-line bg-cream">
                <tr>
                  <th className={th}>Customer</th>
                  <th className={th}>Usually pays</th>
                  <th className={`${th} text-right`}>Visits</th>
                  <th className={`${th} text-right`}>Spent</th>
                  <th className={`${th} text-right`}>Owes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((r) => (
                  <tr key={r.id} className={`hover:bg-cream/60 ${r.active ? "" : "opacity-50"}`}>
                    <td className={td}>
                      <Link href={`/admin/customers/${r.id}`} className="font-medium hover:text-brand-600">
                        {r.name}
                      </Link>
                      <div className="text-xs text-stone-500">{[displayPhone(r.phone), r.company].filter(Boolean).join(" · ") || "—"}</div>
                    </td>
                    <td className={td}>{r.preferred_method ? METHOD[r.preferred_method] ?? r.preferred_method : "—"}</td>
                    <td className={`${td} text-right`}>{r.visits}</td>
                    <td className={`${td} text-right`}>{kes(r.spent)}</td>
                    <td className={`${td} text-right`}>
                      {r.balance > 0 ? (
                        <span className={`font-semibold ${r.credit_limit > 0 && r.balance > r.credit_limit ? "text-brand-700" : ""}`}>{kes(r.balance)}</span>
                      ) : r.credit_allowed ? (
                        <span className="text-xs text-stone-500">credit on</span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={5} className={`${td} py-10 text-center text-stone-500`}>
                      No customers yet. Add one here, from the till, or they appear automatically when they order on the website.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <Card title="Add a customer">
          <form action={addCustomer} className="space-y-3 text-sm">
            <input name="name" required placeholder="Full name" className={`${input} w-full`} />
            <input name="phone" placeholder="Phone, e.g. 0712 345 678" inputMode="tel" className={`${input} w-full`} />
            <input name="company" placeholder="Company / site (optional)" className={`${input} w-full`} />
            <input name="kraPin" placeholder="KRA PIN (for tax invoices)" className={`${input} w-full font-mono uppercase`} />
            <input name="email" type="email" placeholder="Email (optional)" className={`${input} w-full`} />
            <label className="flex items-center gap-2">
              <input type="checkbox" name="creditAllowed" /> Allow buying on credit
            </label>
            <label className="block">
              Credit limit (KES, 0 = no limit)
              <input name="creditLimit" type="number" min={0} defaultValue={0} className={`${input} mt-1 w-full`} />
            </label>
            <button className={`${btn} w-full`}>Add customer</button>
          </form>
        </Card>
      </div>
    </>
  );
}
