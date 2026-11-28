import Link from "next/link";
import { desc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { LinkBtn, PageHeader, Stat, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { dealState, dealStats, fmtWhen, ruleText, scopeText } from "@/server/deals";
import { toDealRule } from "@/server/pricing";

export const metadata = { title: "Deals" };

const STATE: Record<string, string> = {
  live: "bg-brand-600 text-white",
  scheduled: "bg-mblue/10 text-mblue",
  paused: "bg-amber-100 text-amber-800",
  ended: "bg-stone-200 text-stone-600",
};
const STATE_LABEL: Record<string, string> = { live: "Live now", scheduled: "Coming up", paused: "Paused", ended: "Ended" };

export default async function DealsPage() {
  const rows = await db.select().from(s.deals).orderBy(desc(s.deals.startsAt)).limit(200);
  const stats = await dealStats(rows.map((r) => r.id));
  const now = new Date();
  const withMeta = await Promise.all(rows.map(async (d) => ({ d, state: dealState(d, now), scope: await scopeText(d), st: stats.get(d.id) })));
  const order = ["live", "scheduled", "paused", "ended"];
  withMeta.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.state === "ended" ? b.d.endsAt.getTime() - a.d.endsAt.getTime() : a.d.startsAt.getTime() - b.d.startsAt.getTime()));
  const live = withMeta.filter((x) => x.state === "live");
  const year = withMeta.filter((x) => x.d.startsAt.getFullYear() === now.getFullYear());
  const sum = (f: (x: (typeof withMeta)[number]) => number) => year.reduce((a, x) => a + f(x), 0);

  return (
    <>
      <PageHeader
        eyebrow="Promotions"
        title="Deals"
        sub="Black Friday, clearance, contractor weeks: one place for the shop and the website. Deals start and stop on their own."
        actions={<LinkBtn href="/admin/deals/new">New deal</LinkBtn>}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Live now" value={live.length} sub={live.map((x) => x.d.badge || x.d.name).join(" · ") || "No deal running"} />
        <Stat label={`Deal sales ${now.getFullYear()}`} value={kes(sum((x) => x.st?.revenue ?? 0))} sub={`${sum((x) => x.st?.receipts ?? 0)} receipts`} />
        <Stat label="Customers saved" value={kes(sum((x) => x.st?.savings ?? 0))} sub="off the shelf price" />
        <Stat label="Profit on deal items" value={kes(sum((x) => x.st?.profit ?? 0))} sub="after buying price" />
      </div>
      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream">
            <tr>
              <th className={th}>Deal</th>
              <th className={th}>When</th>
              <th className={th}>Where</th>
              <th className={th}>Offer</th>
              <th className={`${th} text-right`}>Sales</th>
              <th className={`${th} text-right`}>Saved</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {withMeta.map(({ d, state, scope, st }) => (
              <tr key={d.id} className="hover:bg-cream/60">
                <td className={td}>
                  <span className={`mr-2 rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-[0.06em] ${STATE[state]}`}>{STATE_LABEL[state]}</span>
                  <Link href={`/admin/deals/${d.id}`} className="font-medium hover:text-brand-600">
                    {d.name}
                  </Link>
                  <div className="mt-0.5 text-xs text-stone-500">{scope}</div>
                </td>
                <td className={`${td} whitespace-nowrap text-xs`}>
                  {fmtWhen(d.startsAt)}
                  <div className="text-stone-500">to {fmtWhen(d.endsAt)}</div>
                </td>
                <td className={`${td} text-xs`}>{[d.inStore && "Shop", d.onWeb && "Website"].filter(Boolean).join(" + ")}</td>
                <td className={`${td} text-sm`}>{ruleText(toDealRule(d))}</td>
                <td className={`${td} text-right`}>
                  {st ? kes(st.revenue) : "—"}
                  {st && <div className="text-xs text-stone-500">{st.receipts} receipts</div>}
                </td>
                <td className={`${td} text-right`}>{st ? kes(st.savings) : "—"}</td>
              </tr>
            ))}
            {!withMeta.length && (
              <tr>
                <td colSpan={6} className={`${td} py-12 text-center text-stone-500`}>
                  No deals yet. <Link href="/admin/deals/new" className="underline">Set up Black Friday</Link> or any other offer.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
