import Link from "next/link";
import { Card, PageHeader, Stat, td, th } from "@/components/ui";
import { dashboardTotals, lowStock, salesByDay, todaySummary, topTints } from "@/server/reports";
import { supplierSummaries } from "@/server/suppliers";
import { etimsCounts } from "@/server/etims";
import { etimsConfig } from "@/server/etims/config";
import { currentDeals } from "@/server/pricing";
import { listBatches } from "@/server/batches";
import { kes } from "@/lib/units";
import { BRAND, chartLabel } from "@brand/brand";

export const metadata = { title: "Dashboard" };

/** A dashboard figure that opens the page behind it. `alert` turns the value red. */
function Tile({ href, label, value, sub, alert }: { href: string; label: string; value: React.ReactNode; sub?: React.ReactNode; alert?: boolean }) {
  return (
    <Link href={href} className="block rounded-lg transition hover:-translate-y-0.5 hover:shadow-lift">
      <Stat label={label} value={<span className={alert ? "text-brand-700" : ""}>{value}</span>} sub={sub} />
    </Link>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <h2 className="mb-2 text-[0.68rem] font-bold uppercase tracking-[0.15em] text-stone-500">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

const now = () => new Date();
const dayLabel = (d: string) => new Date(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" });

export default async function Dashboard() {
  const [t, low, days, tints, totals, suppliers, kra, deals, batches] = await Promise.all([
    todaySummary(),
    lowStock(15),
    salesByDay(14),
    topTints(30),
    dashboardTotals(),
    supplierSummaries(),
    etimsCounts(),
    currentDeals(),
    listBatches({ onlyLeft: true }),
  ]);
  const max = Math.max(1, ...days.map((d) => d.total));
  const METHOD: Record<string, string> = { cash: "Cash", mpesa_stk: "M-Pesa (prompt)", mpesa_manual: "M-Pesa (till code)", card: "Card", credit: "On account (credit)" };
  const kraMode = etimsConfig().mode;
  const kraStuck = kra.pending + kra.failed;
  const owedSuppliers = suppliers.reduce((a, x) => a + x.owed, 0);
  const overdueSuppliers = suppliers.reduce((a, x) => a + x.overdue, 0);
  const live = deals.filter((d) => new Date(d.startsAt) <= now()); // currentDeals() already drops ended and paused ones
  const expired = batches.filter((b) => b.daysLeft != null && b.daysLeft < 0);
  const expiring = batches.filter((b) => b.daysLeft != null && b.daysLeft >= 0 && b.daysLeft <= 30);
  const qty = (bs: typeof batches) => bs.reduce((a, b) => a + b.qtyLeft, 0);
  const take = totals.lastTake;

  return (
    <>
      <PageHeader eyebrow={BRAND.locationLabel} title="Dashboard" sub={`Today at ${BRAND.name}. Click any figure to open it.`} />

      <Section title="Today">
        <Tile href="/admin/sales" label="Till sales today" value={kes(t.sales.total)} sub={`${t.sales.n} receipts`} />
        <Tile href="/admin/orders" label="Open web orders" value={t.openOrders} sub={t.openOrders ? "waiting to be confirmed or sent" : "none waiting"} alert={t.openOrders > 0} />
        <Tile href="/admin/payments" label="M-Pesa codes to verify" value={t.unverified.n} sub={t.unverified.n ? kes(t.unverified.amount) : "all matched"} alert={t.unverified.n > 0} />
        <Tile
          href="/admin/etims"
          label="KRA eTIMS"
          value={kraMode === "off" ? "Off" : kraStuck ? `${kraStuck} waiting` : "All signed"}
          sub={kraMode === "off" ? "sales are not sent to KRA" : `${kra.signed_today} signed today${kraMode === "test" ? " · test mode" : ""}`}
          alert={kraMode !== "off" && kraStuck > 0}
        />
      </Section>

      <Section title="Money">
        <Tile href="/admin/credit" label="Customers owe" value={kes(totals.credit.owed)} sub={`${totals.credit.customers} customers${totals.credit.old ? ` · ${totals.credit.old} unpaid 30+ days` : ""}`} alert={totals.credit.old > 0} />
        <Tile href="/admin/suppliers" label="Owed to suppliers" value={kes(owedSuppliers)} sub={overdueSuppliers ? `${kes(overdueSuppliers)} overdue` : "nothing overdue"} alert={overdueSuppliers > 0} />
        <Tile href="/admin/deals" label="Deals running" value={live.length} sub={live.map((d) => d.badge || d.name).join(" · ") || (deals.length ? `${deals.length} coming up` : "none")} />
        <Tile href="/admin/reports" label="Reports" value={<span className="text-2xl">Daily · Annual · Stock</span>} sub="Excel downloads" />
      </Section>

      <Section title="Stock and shelf life">
        <Tile href="/admin/stock" label="Stock value" value={kes(totals.stockValue)} sub="at buying price" />
        <Tile href="/admin/stock?filter=low" label="To reorder" value={low.length} sub={low.length ? "at or below reorder level" : "nothing low"} alert={low.length > 0} />
        <Tile href="/admin/stock/expiry?view=expired" label="Expired on the shelf" value={qty(expired)} sub={expired.length ? `${expired.length} batch(es): write off` : `${qty(expiring)} expiring in 30 days`} alert={expired.length > 0} />
        <Tile
          href={take ? `/admin/stock/takes/${take.id}` : "/admin/stock/takes"}
          label="Last stock take"
          value={<span className="text-2xl">{take ? dayLabel(take.at) : "None yet"}</span>}
          sub={take ? `${take.name}${take.status === "counting" ? " · still counting" : ""}` : "start one in Stock takes"}
        />
      </Section>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card title="Takings today by method">
          {t.byMethod.length === 0 ? (
            <p className="text-sm text-stone-500">No sales yet today.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {t.byMethod.map((m) => (
                <li key={m.method} className="flex justify-between">
                  <span>{METHOD[m.method] ?? m.method}</span>
                  <span className="font-medium">{kes(m.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Sales, last 14 days">
          <div className="flex h-36 items-end gap-1" role="img" aria-label="Daily sales bar chart">
            {days.map((d) => (
              <div key={d.day} className="group relative flex-1">
                <div className="rounded-t bg-brand-500" style={{ height: `${Math.max(2, (d.total / max) * 130)}px` }} />
                <div className="pointer-events-none absolute -top-8 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-stone-800 px-1.5 py-0.5 text-xs text-white group-hover:block">
                  {d.day.slice(5)}: {kes(d.total)}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-stone-500">
            <span>{days[0]?.day.slice(5)}</span>
            <span>today</span>
          </div>
        </Card>

        <Card title="Reorder now" className="lg:col-span-1">
          {low.length === 0 ? (
            <p className="text-sm text-stone-500">Nothing at or below its reorder level. Set reorder levels on each product.</p>
          ) : (
            <table className="w-full">
              <thead><tr><th className={th}>Item</th><th className={`${th} text-right`}>On hand</th><th className={`${th} text-right`}>Reorder at</th></tr></thead>
              <tbody className="divide-y">
                {low.map((r) => (
                  <tr key={r.sku_id}>
                    <td className={td}><Link href={`/admin/stock/${r.sku_id}`} className="hover:underline">{r.product} · {r.label}{r.base ? ` · ${r.base}` : ""}</Link></td>
                    <td className={`${td} text-right ${r.qty < 0 ? "font-semibold text-red-600" : ""}`}>{r.qty}</td>
                    <td className={`${td} text-right`}>{r.reorder_level}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {BRAND.features.tinting && (
          <Card title="Most-tinted colours, 30 days">
            {tints.length === 0 ? (
              <p className="text-sm text-stone-500">No tinted sales yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {tints.map((c) => (
                  <li key={c.chart + c.code} className="flex items-center gap-3">
                    <span className="h-6 w-6 rounded border" style={{ background: c.hex }} />
                    <span className="flex-1">{chartLabel(c.chart)} {c.code} · {c.name}</span>
                    <span className="text-stone-500">{c.litres} L</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
