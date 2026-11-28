import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Card, PageHeader, Stat, btnGhost, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { fmtDay, listBatches } from "@/server/batches";
import { writeOffBatch } from "../../actions";
import { ExpiryChip } from "../../ExpiryChip";

export const metadata = { title: "Batch" };

const REASON: Record<string, string> = {
  receive: "Received", opening: "Opening stock", sale: "Till sale", web_order: "Web order", sale_void: "Sale voided: back in",
  web_order_cancel: "Web order cancelled: back in", count: "Stock take", adjustment: "Correction", damage: "Damaged", expired: "Expired: written off", return: "Customer return",
};
const n = (x: number) => x.toLocaleString("en-KE", { maximumFractionDigits: 2 });

export default async function BatchPage(props: PageProps<"/admin/stock/batches/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const [b] = await listBatches({ batchId: id });
  if (!b) notFound();
  const moves = (
    await db.execute(sql`
      select bm.id, bm.reason::text, bm.qty_delta::float qty, bm.created_at, s.id sale_id, s.number, coalesce(c.name, s.customer_name) customer, c.phone, u.name by_user
      from batch_movements bm
      left join sales s on s.id = bm.sale_id left join customers c on c.id = s.customer_id
      left join stock_movements m on m.id = bm.movement_id left join users u on u.id = m.user_id
      where bm.batch_id = ${id} order by bm.created_at, bm.id`)
  ).rows as { id: number; reason: string; qty: number; created_at: string; sale_id: string | null; number: string | null; customer: string | null; phone: string | null; by_user: string | null }[];
  const named = moves.filter((m) => m.customer);

  return (
    <>
      <PageHeader
        eyebrow="Batch"
        title={`${b.item} · ${b.batchNo ?? `batch #${b.id}`}`}
        sub={
          <>
            {b.source === "receive" ? `Delivered ${fmtDay(b.receivedAt.toISOString().slice(0, 10))}${b.supplier ? ` by ${b.supplier}` : ""}` : `Added ${fmtDay(b.receivedAt.toISOString().slice(0, 10))} (${b.source})`} ·{" "}
            <Link href={`/admin/stock/${b.skuId}`} className="underline">
              all batches of this item
            </Link>
          </>
        }
        actions={
          <Link href="/admin/stock/expiry" className={btnGhost}>
            Shelf life
          </Link>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Expiry" value={<span className="text-2xl">{fmtDay(b.expiresOn)}</span>} sub={<ExpiryChip days={b.daysLeft} />} />
        <Stat label="Received" value={n(b.qtyIn)} />
        <Stat label="Sold" value={n(b.sold)} sub={`${named.length ? `${new Set(named.map((m) => m.customer)).size} named customer(s)` : "walk-in customers"}`} />
        <Stat label="Written off" value={n(b.writtenOff)} sub={b.otherOut ? `${n(b.otherOut)} other (counts, corrections)` : undefined} />
        <Stat label="Left" value={n(b.qtyLeft)} sub={kes(b.value)} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card title="Where every unit went">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>When</th>
                <th className={th}>What</th>
                <th className={th}>Customer</th>
                <th className={`${th} text-right`}>Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {moves.map((m) => (
                <tr key={m.id}>
                  <td className={`${td} whitespace-nowrap`}>{new Date(m.created_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className={td}>
                    {REASON[m.reason] ?? m.reason}
                    {m.number && (
                      <>
                        {" · "}
                        <Link className="underline" href={`/admin/sales/${m.sale_id}`}>
                          {m.number}
                        </Link>
                      </>
                    )}
                    {m.by_user && <span className="text-xs text-stone-500"> · {m.by_user}</span>}
                  </td>
                  <td className={td}>{m.customer ? `${m.customer}${m.phone ? ` · ${m.phone.replace(/^254/, "0")}` : ""}` : ""}</td>
                  <td className={`${td} text-right ${m.qty < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {m.qty > 0 ? "+" : ""}
                    {n(m.qty)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div className="space-y-4">
          {b.qtyLeft > 0 && (
            <Card title="Take off the shelf">
              <form action={writeOffBatch} className="space-y-2 text-sm">
                <input type="hidden" name="batchId" value={b.id} />
                <input name="qty" type="number" step="any" min="0" max={b.qtyLeft} defaultValue={b.qtyLeft} className={`${input} w-full`} />
                <select name="reason" defaultValue={b.daysLeft != null && b.daysLeft < 0 ? "expired" : "damage"} className={`${input} w-full`}>
                  <option value="expired">Expired</option>
                  <option value="damage">Damaged / leaking</option>
                </select>
                <input name="note" placeholder="Note (optional)" className={`${input} w-full`} />
                <button className={`${btnGhost} w-full`}>Write off</button>
              </form>
            </Card>
          )}
          {named.length > 0 && (
            <Card title="If this batch is recalled">
              <p className="text-sm text-stone-600">These customers bought from it:</p>
              <ul className="mt-2 space-y-1 text-sm">
                {[...new Map(named.map((m) => [m.customer, m])).values()].map((m) => (
                  <li key={m.customer}>
                    {m.customer} {m.phone && <span className="text-stone-500">· {m.phone.replace(/^254/, "0")}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
