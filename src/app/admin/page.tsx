import Link from "next/link";
import { Card, PageHeader, Stat, td, th } from "@/components/ui";
import { lowStock, salesByDay, todaySummary, topTints } from "@/server/reports";
import { kes } from "@/lib/units";
import { BRAND, chartLabel } from "@brand/brand";

export default async function Dashboard() {
  const [t, low, days, tints] = await Promise.all([todaySummary(), lowStock(15), salesByDay(14), topTints(30)]);
  const max = Math.max(1, ...days.map((d) => d.total));
  const METHOD: Record<string, string> = { cash: "Cash", mpesa_stk: "M-Pesa (prompt)", mpesa_manual: "M-Pesa (till code)", card: "Card", credit: "On account (credit)" };

  return (
    <>
      <PageHeader eyebrow={BRAND.locationLabel} title="Dashboard" sub={`Today at ${BRAND.name}`} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Till sales today" value={kes(t.sales.total)} sub={`${t.sales.n} receipts`} />
        <Stat label="Open web orders" value={<Link href="/admin/orders" className="hover:underline">{t.openOrders}</Link>} />
        <Stat label="Low or negative stock" value={<Link href="/admin/stock?filter=low" className="hover:underline">{low.length}</Link>} />
        <Stat label="M-Pesa codes to verify" value={<Link href="/admin/payments" className="hover:underline">{t.unverified.n}</Link>} sub={t.unverified.n ? kes(t.unverified.amount) : "all matched"} />
      </div>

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
      </div>
    </>
  );
}
