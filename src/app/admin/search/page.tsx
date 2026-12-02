import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { allWords } from "@/server/search";
import { PageHeader, StatusPill, btn, input, param, when } from "@/components/ui";
import { kes } from "@/lib/units";
import { normalisePhone } from "@/server/mpesa";
import { displayPhone } from "@/server/customers";
import { chartLabel } from "@brand/brand";

export const metadata = { title: "Search" };

const LIMIT = 8;

type Group = { key: string; title: string; all?: string; rows: { href: string; main: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }[] };

/** One box that finds anything: receipts, M-Pesa codes, customers, products, barcodes, suppliers, invoices, batches, colours. */
export default async function SearchPage(props: PageProps<"/admin/search">) {
  const q = param((await props.searchParams).q);
  const like = `%${q}%`;
  // 0712 345 678 finds customers saved as 254712345678
  const phone = normalisePhone(q) ?? "-";
  const num = /^\d{1,9}$/.test(q) ? Number(q) : -1;

  const groups: Group[] = [];
  if (q.length >= 2) {
    const run = async <T,>(query: ReturnType<typeof sql>) => (await db.execute(query)).rows as T[];
    const [sales, customers, skus, suppliers, deliveries, batches, colours, mpesa] = await Promise.all([
      run<{ id: string; number: string; status: string; channel: string; sold_at: string; total: number; customer_name: string | null; hit: string | null }>(sql`
        select s.id, s.number, s.status, s.channel, s.sold_at, s.total, s.customer_name,
               (select p.method::text || ' ' || p.reference from payments p where p.sale_id = s.id and p.reference ilike ${like} limit 1) hit
        from sales s
        where s.number ilike ${like} or s.customer_name ilike ${like} or s.customer_phone in (${q}, ${phone})
           or s.etims_invoice_no = ${num}
           or exists (select 1 from payments p where p.sale_id = s.id and (p.reference ilike ${like} or p.phone = ${phone}))
        order by s.sold_at desc limit ${LIMIT + 1}`),
      run<{ id: number; name: string; phone: string | null; company: string | null; kra_pin: string | null; balance: number }>(sql`
        select c.id, c.name, c.phone, c.company, c.kra_pin, coalesce((select sum(amount) from customer_ledger l where l.customer_id = c.id), 0)::int balance
        from customers c
        where c.name ilike ${like} or c.company ilike ${like} or c.email ilike ${like} or c.kra_pin ilike ${like} or c.phone in (${q}, ${phone})
        order by c.active desc, c.last_purchase_at desc nulls last limit ${LIMIT + 1}`),
      run<{ id: number; name: string; label: string; base: string | null; code: string; barcode: string | null; price: number; qty: number | null; active: boolean }>(sql`
        select k.id, p.name, k.label, b.name base, k.code, k.barcode, k.price, k.active,
               (select sum(qty) from stock_levels sl where sl.sku_id = coalesce(k.stock_from_sku_id, k.id))::float qty
        from skus k join products p on p.id = k.product_id left join product_bases b on b.id = k.base_id
        where p.name ilike ${like} or k.code ilike ${like} or k.barcode = ${q} or ${allWords(sql`p.name || ' ' || k.label || ' ' || coalesce(b.name, '') || ' ' || k.code`, q)}
        order by k.active desc, p.name, b.tier nulls first, k.sort_order limit ${LIMIT + 1}`),
      run<{ id: number; name: string; phone: string | null; contact_name: string | null }>(sql`
        select id, name, phone, contact_name from suppliers
        where name ilike ${like} or contact_name ilike ${like} or email ilike ${like} or phone in (${q}, ${phone})
        order by active desc, name limit ${LIMIT + 1}`),
      run<{ id: number; reference: string | null; supplier: string | null; created_at: string; total: number }>(sql`
        select g.id, g.reference, sp.name supplier, g.created_at, g.total
        from goods_receipts g left join suppliers sp on sp.id = g.supplier_id
        where g.reference ilike ${like} or g.note ilike ${like}
        order by g.created_at desc limit ${LIMIT + 1}`),
      run<{ id: number; batch_no: string; expires_on: string | null; qty_left: number; name: string; label: string }>(sql`
        select bt.id, bt.batch_no, bt.expires_on::text expires_on, bt.qty_left::float qty_left, p.name, k.label
        from stock_batches bt join skus k on k.id = bt.sku_id join products p on p.id = k.product_id
        where bt.batch_no ilike ${like}
        order by bt.received_at desc limit ${LIMIT + 1}`),
      run<{ id: number; chart_id: string; code: string; name: string; hex: string; sold: number }>(sql`
        select c.id, c.chart_id, c.code, c.name, c.hex, (select count(*) from sale_lines l where l.colour_id = c.id)::int sold
        from colours c where c.code ilike ${like} or c.name ilike ${like}
        order by sold desc, c.name limit ${LIMIT + 1}`),
      run<{ trans_id: string; amount: number; phone: string | null; created_at: string }>(sql`
        select e.trans_id, e.amount, e.phone, e.created_at from mpesa_events e
        where e.trans_id ilike ${like} and not exists (select 1 from payments p where p.reference = e.trans_id)
        order by e.created_at desc limit ${LIMIT + 1}`),
    ]);
    const enc = encodeURIComponent(q);
    groups.push(
      {
        key: "sales",
        title: "Sales & web orders",
        all: `/admin/sales?q=${enc}`,
        rows: sales.map((r) => ({
          href: `/admin/sales/${r.id}`,
          main: <span className="font-mono">{r.number}</span>,
          sub: [when(r.sold_at), r.customer_name, r.hit?.replace("_", " ")].filter(Boolean).join(" · "),
          right: (
            <span className="flex items-center gap-2">
              <StatusPill status={r.status} />
              {kes(r.total)}
            </span>
          ),
        })),
      },
      {
        key: "customers",
        title: "Customers",
        all: `/admin/customers?q=${enc}`,
        rows: customers.map((r) => ({
          href: `/admin/customers/${r.id}`,
          main: r.name,
          sub: [displayPhone(r.phone), r.company, r.kra_pin && `PIN ${r.kra_pin}`].filter(Boolean).join(" · "),
          right: r.balance > 0 ? <span className="text-amber-700">owes {kes(r.balance)}</span> : null,
        })),
      },
      {
        key: "products",
        title: "Products",
        all: `/admin/stock?q=${enc}`,
        rows: skus.map((r) => ({
          href: `/admin/stock/${r.id}`,
          main: [r.name, r.label, r.base].filter(Boolean).join(" · "),
          sub: [r.code, r.barcode && `barcode ${r.barcode}`, !r.active && "inactive"].filter(Boolean).join(" · "),
          right: (
            <span>
              {kes(r.price)} <span className="text-stone-500">· {r.qty ?? 0} in stock</span>
            </span>
          ),
        })),
      },
      {
        key: "suppliers",
        title: "Suppliers",
        all: `/admin/suppliers`,
        rows: suppliers.map((r) => ({ href: `/admin/suppliers/${r.id}`, main: r.name, sub: [r.contact_name, displayPhone(r.phone)].filter(Boolean).join(" · ") })),
      },
      {
        key: "deliveries",
        title: "Deliveries",
        all: `/admin/stock/deliveries?q=${enc}`,
        rows: deliveries.map((r) => ({
          href: `/admin/stock/deliveries/${r.id}`,
          main: r.reference ? `Invoice ${r.reference}` : `Delivery #${r.id}`,
          sub: [r.supplier, when(r.created_at)].filter(Boolean).join(" · "),
          right: kes(r.total),
        })),
      },
      {
        key: "batches",
        title: "Batches",
        rows: batches.map((r) => ({
          href: `/admin/stock/batches/${r.id}`,
          main: <span className="font-mono">{r.batch_no}</span>,
          sub: `${r.name} · ${r.label}${r.expires_on ? ` · expires ${r.expires_on}` : ""}`,
          right: `${r.qty_left} left`,
        })),
      },
      {
        key: "colours",
        title: "Colours",
        all: `/admin/colours?q=${enc}`,
        rows: colours.map((r) => ({
          href: `/admin/colours?q=${encodeURIComponent(r.code)}`,
          main: (
            <span className="flex items-center gap-2">
              <span className="h-4 w-4 rounded-sm border border-black/10" style={{ background: r.hex }} />
              {r.name} <span className="font-mono text-stone-500">{r.code}</span>
            </span>
          ),
          sub: chartLabel(r.chart_id),
          right: r.sold ? `tinted ${r.sold}×` : null,
        })),
      },
      {
        key: "mpesa",
        title: "M-Pesa payments with no sale",
        all: `/admin/payments?q=${enc}`,
        rows: mpesa.map((r) => ({
          href: `/admin/payments?q=${encodeURIComponent(r.trans_id)}`,
          main: <span className="font-mono">{r.trans_id}</span>,
          sub: [displayPhone(r.phone), when(r.created_at)].filter(Boolean).join(" · "),
          right: kes(r.amount),
        })),
      },
    );
  }
  const found = groups.filter((g) => g.rows.length);

  return (
    <>
      <PageHeader eyebrow="Search" title={q ? `“${q}”` : "Search everything"} sub="Receipt numbers, M-Pesa codes, customers, phone numbers, products, barcodes, suppliers, invoices, batch numbers and colours." />
      <form action="/admin/search" className="mb-6 flex gap-2">
        <input name="q" defaultValue={q} autoFocus placeholder="e.g. T1-000123, SKL3X…, 0712 345 678, Silk 20L, batch 24A1" className={`${input} flex-1 py-3 text-base`} />
        <button className={btn}>Search</button>
      </form>
      {q.length === 1 && <p className="text-sm text-stone-500">Type at least two characters.</p>}
      {q.length >= 2 && !found.length && <p className="rounded-lg border border-line bg-white p-8 text-center text-stone-500 shadow-card">Nothing matches “{q}”.</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {found.map((g) => (
          <section key={g.key} className="rounded-lg border border-line bg-white shadow-card">
            <h2 className="flex items-baseline justify-between border-b border-line px-5 py-3 font-serif text-lg">
              {g.title}
              {g.rows.length > LIMIT && g.all && (
                <Link href={g.all} className="font-sans text-xs text-brand-700 underline">
                  See all
                </Link>
              )}
            </h2>
            <ul className="divide-y">
              {g.rows.slice(0, LIMIT).map((r, i) => (
                <li key={i}>
                  <Link href={r.href} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-cream">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.main}</span>
                      {r.sub && <span className="block truncate text-xs text-stone-500">{r.sub}</span>}
                    </span>
                    {r.right && <span className="shrink-0 text-right">{r.right}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
