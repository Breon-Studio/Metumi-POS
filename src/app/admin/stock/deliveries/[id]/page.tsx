import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PageHeader, Stat, TableCard, btnGhost, td, th, when } from "@/components/ui";
import { kes } from "@/lib/units";
import { ageInvoices } from "@/server/suppliers";
import { fmtDay } from "@/server/batches";
import { todayInNairobi } from "@/lib/dates";
import { ExpiryChip } from "../../ExpiryChip";

export const metadata = { title: "Delivery" };

type Line = { sku_id: number; item: string; code: string; qty: number; unit_cost: number | null; batch_id: number | null; batch_no: string | null; expires_on: string | null; days: number | null; qty_left: number | null };

export default async function DeliveryPage(props: PageProps<"/admin/stock/deliveries/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const [g] = (
    await db.execute(sql`
      select g.id, g.created_at, g.reference, g.note, g.total, g.supplier_id, (g.due_date at time zone 'Africa/Nairobi')::date::text due_day, sp.name supplier, u.name by_user, l.name location
      from goods_receipts g left join suppliers sp on sp.id = g.supplier_id left join users u on u.id = g.user_id join locations l on l.id = g.location_id
      where g.id = ${id}`)
  ).rows as { id: number; created_at: string; reference: string | null; note: string | null; total: number; due_day: string | null; supplier_id: number | null; supplier: string | null; by_user: string | null; location: string }[];
  if (!g) notFound();

  const [lines, ledger] = await Promise.all([
    db.execute(sql`
      select m.sku_id, p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, k.code, m.qty_delta::float qty, m.unit_cost,
             b.id batch_id, b.batch_no, b.expires_on::text expires_on, (b.expires_on - (now() at time zone 'Africa/Nairobi')::date) days, b.qty_left::float qty_left
      from stock_movements m join skus k on k.id = m.sku_id join products p on p.id = k.product_id left join product_bases pb on pb.id = k.base_id
      left join batch_movements bm on bm.movement_id = m.id left join stock_batches b on b.id = bm.batch_id
      where m.receipt_id = ${id} order by m.id`),
    g.supplier_id
      ? db.execute(sql`select amount, due_date, created_at, receipt_id from supplier_ledger where supplier_id = ${g.supplier_id} order by created_at, id`)
      : Promise.resolve({ rows: [] }),
  ]);
  const rows = lines.rows as Line[];
  // how much of this delivery is still unpaid: payments clear the oldest deliveries first
  const ledgerRows = ledger.rows as { amount: number; due_date: string | null; created_at: string; receipt_id: number | null }[];
  const invoices = ledgerRows.filter((r) => Number(r.amount) > 0);
  const aged = ageInvoices(ledgerRows);
  const idx = invoices.findIndex((r) => r.receipt_id === id);
  const open = idx >= 0 ? aged[idx].open : null;
  const overdue = !!open && !!g.due_day && g.due_day < todayInNairobi();
  const units = rows.reduce((a, r) => a + r.qty, 0);

  return (
    <>
      <PageHeader
        eyebrow="Delivery"
        title={g.reference ? `Invoice ${g.reference}` : `Delivery #${g.id}`}
        sub={
          <>
            {g.supplier_id ? <Link href={`/admin/suppliers/${g.supplier_id}`} className="underline">{g.supplier}</Link> : "No supplier recorded"} · received {when(g.created_at)}
            {g.by_user && ` by ${g.by_user}`} · {g.location}
          </>
        }
        actions={
          <Link href="/admin/stock/deliveries" className={btnGhost}>
            All deliveries
          </Link>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Value at buying price" value={kes(g.total)} />
        <Stat label="Items" value={units.toLocaleString("en-KE")} sub={`${rows.length} line${rows.length === 1 ? "" : "s"}`} />
        <Stat label="Due" value={<span className="text-2xl">{g.due_day ? fmtDay(g.due_day) : "On delivery"}</span>} />
        <Stat
          label="Still to pay"
          value={<span className={overdue ? "text-brand-700" : ""}>{open == null ? "—" : kes(open)}</span>}
          sub={open == null ? "not on the supplier's account" : open === 0 ? "paid" : overdue ? "overdue" : "not due yet"}
        />
      </div>
      {g.note && <p className="mb-4 rounded-lg border border-line bg-white px-4 py-3 text-sm shadow-card">{g.note}</p>}
      <TableCard
        cols={6}
        empty={!rows.length && "No items on this delivery."}
        head={
          <>
            <th className={th}>Item</th>
            <th className={th}>Batch</th>
            <th className={th}>Expiry</th>
            <th className={`${th} text-right`}>Qty</th>
            <th className={`${th} text-right`}>Unit cost</th>
            <th className={`${th} text-right`}>Value</th>
          </>
        }
      >
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-stone-50">
            <td className={td}>
              <Link href={`/admin/stock/${r.sku_id}`} className="hover:underline">
                {r.item}
              </Link>
              <div className="font-mono text-xs text-stone-500">{r.code}</div>
            </td>
            <td className={td}>
              {r.batch_id ? (
                <Link href={`/admin/stock/batches/${r.batch_id}`} className="font-mono text-xs underline hover:text-brand-600">
                  {r.batch_no ?? `#${r.batch_id}`}
                </Link>
              ) : (
                <span className="text-stone-400">—</span>
              )}
              {r.qty_left != null && <div className="text-xs text-stone-500">{r.qty_left} left</div>}
            </td>
            <td className={td}>{r.batch_id ? <span className="flex flex-col items-start gap-1">{fmtDay(r.expires_on)}<ExpiryChip days={r.days} /></span> : "—"}</td>
            <td className={`${td} text-right`}>{r.qty}</td>
            <td className={`${td} text-right`}>{r.unit_cost == null ? "—" : kes(r.unit_cost)}</td>
            <td className={`${td} text-right font-medium`}>{r.unit_cost == null ? "—" : kes(Math.round(r.unit_cost * r.qty))}</td>
          </tr>
        ))}
      </TableCard>
    </>
  );
}
