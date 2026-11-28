import Link from "next/link";
import { notFound } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, Stat, btnGhost, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { dealState, dealStats, fmtWhen, ruleText, scopeText, toLocal } from "@/server/deals";
import { toDealRule } from "@/server/pricing";
import { DealForm } from "../DealForm";
import { formProps } from "../form-data";
import { deleteDeal, duplicateDeal, endDealNow, setDealActive } from "../actions";

export const metadata = { title: "Deal" };

const LABEL = { live: "Live now", scheduled: "Coming up", paused: "Paused", ended: "Ended" } as const;

export default async function DealPage(props: PageProps<"/admin/deals/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await props.searchParams;
  const [d] = await db.select().from(s.deals).where(eq(s.deals.id, id));
  if (!d) notFound();
  const state = dealState(d);
  const [stats, scope, byDay, top, form] = await Promise.all([
    dealStats([id]).then((m) => m.get(id)),
    scopeText(d),
    db
      .execute(sql`
        select (sa.sold_at at time zone 'Africa/Nairobi')::date::text as day, count(distinct sa.id)::int receipts, sum(l.qty)::float units,
               sum(l.line_total)::int revenue, sum(round((coalesce(l.list_price, l.unit_price) - l.unit_price) * l.qty))::int savings
        from sale_lines l join sales sa on sa.id = l.sale_id
        where l.deal_id = ${id} and sa.status in ('completed','fulfilled')
        group by 1 order by 1`)
      .then((r) => r.rows as { day: string; receipts: number; units: number; revenue: number; savings: number }[]),
    db
      .execute(sql`
        select p.name || ' · ' || k.label || coalesce(' · ' || pb.name, '') item, sum(l.qty)::float units, sum(l.line_total)::int revenue,
               sum(round((coalesce(l.list_price, l.unit_price) - l.unit_price) * l.qty))::int savings
        from sale_lines l join sales sa on sa.id = l.sale_id join skus k on k.id = l.sku_id join products p on p.id = k.product_id
        left join product_bases pb on pb.id = k.base_id
        where l.deal_id = ${id} and sa.status in ('completed','fulfilled')
        group by 1 order by 3 desc limit 15`)
      .then((r) => r.rows as { item: string; units: number; revenue: number; savings: number }[]),
    formProps({
      id: d.id,
      name: d.name,
      badge: d.badge ?? "",
      description: d.description,
      startsAt: toLocal(d.startsAt),
      endsAt: toLocal(d.endsAt),
      inStore: d.inStore,
      onWeb: d.onWeb,
      kind: d.kind,
      value: d.value,
      minQty: Number(d.minQty),
      scope: d.scope,
      targetIds: d.targetIds ?? [],
    }),
  ]);
  const used = (stats?.receipts ?? 0) > 0;

  return (
    <>
      <PageHeader
        eyebrow={`Deal · ${LABEL[state]}`}
        title={d.name}
        sub={
          <>
            {ruleText(toDealRule(d))} · {scope} · {[d.inStore && "shop", d.onWeb && "website"].filter(Boolean).join(" + ")}
            <br />
            {fmtWhen(d.startsAt)} to {fmtWhen(d.endsAt)} · <Link href="/admin/deals" className="underline">All deals</Link>
          </>
        }
        actions={
          <>
            {state !== "ended" && (
              <form action={setDealActive}>
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="active" value={String(!d.active)} />
                <button className={btnGhost}>{d.active ? "Pause" : "Switch on"}</button>
              </form>
            )}
            {state === "live" && (
              <form action={endDealNow}>
                <input type="hidden" name="id" value={d.id} />
                <button className={btnGhost}>End now</button>
              </form>
            )}
            <form action={duplicateDeal}>
              <input type="hidden" name="id" value={d.id} />
              <button className={btnGhost}>Run again</button>
            </form>
            {!used && (
              <form action={deleteDeal}>
                <input type="hidden" name="id" value={d.id} />
                <button className={btnGhost}>Delete</button>
              </form>
            )}
          </>
        }
      />
      {sp.saved && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">Saved. Tills pick up changes within a minute; the website within two.</p>}
      {sp.copied && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">This is a paused copy. Set the new dates, save, then switch it on.</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Deal sales" value={kes(stats?.revenue ?? 0)} sub={`${stats?.receipts ?? 0} receipts · ${stats?.store ?? 0} shop, ${stats?.web ?? 0} web`} />
        <Stat label="Units sold" value={(stats?.units ?? 0).toLocaleString("en-KE")} />
        <Stat label="Customers saved" value={kes(stats?.savings ?? 0)} sub="off the shelf price" />
        <Stat label="Profit" value={stats?.profit == null ? "—" : kes(stats.profit)} sub="deal items, after buying price" />
      </div>

      {used && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Card title="Day by day">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Day</th>
                  <th className={`${th} text-right`}>Receipts</th>
                  <th className={`${th} text-right`}>Sales</th>
                  <th className={`${th} text-right`}>Saved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {byDay.map((r) => (
                  <tr key={r.day}>
                    <td className={td}>{new Date(`${r.day}T12:00:00+03:00`).toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short" })}</td>
                    <td className={`${td} text-right`}>{r.receipts}</td>
                    <td className={`${td} text-right`}>{kes(r.revenue)}</td>
                    <td className={`${td} text-right`}>{kes(r.savings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Best sellers on this deal">
            <table className="w-full">
              <tbody className="divide-y divide-line">
                {top.map((r) => (
                  <tr key={r.item}>
                    <td className={td}>{r.item}</td>
                    <td className={`${td} text-right`}>{r.units}</td>
                    <td className={`${td} text-right`}>{kes(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      <h2 className="mb-4 mt-10 font-serif text-2xl">Edit deal</h2>
      {used && <p className="mb-4 text-sm text-stone-600">Past receipts keep the price they were sold at; changes only affect sales from now on.</p>}
      <DealForm {...form} />
    </>
  );
}
