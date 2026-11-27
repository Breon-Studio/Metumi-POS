import Link from "next/link";
import { Card, PageHeader, Stat, btn, btnGhost, input, td, th } from "@/components/ui";
import { getDailyReport } from "@/server/daily-report";
import { todayInNairobi } from "@/lib/dates";
import { kes } from "@/lib/units";

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export default async function ReportsPage(props: PageProps<"/admin/reports">) {
  const sp = await props.searchParams;
  const today = todayInNairobi();
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const r = await getDailyReport(date);
  const margin = r.costedNet ? r.profit / r.costedNet : 0;
  const tillTotal = r.takings.filter((t) => t.method !== "credit").reduce((a, t) => a + t.amount, 0);
  const repaid = r.repayments.reduce((a, x) => a + x.amount, 0);
  const label = new Date(`${date}T12:00:00+03:00`).toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <PageHeader
        eyebrow="Reports"
        title="Daily sales report"
        sub={label}
        actions={
          <a href={`/api/admin/reports/daily?date=${date}`} className={btn}>
            Download Excel
          </a>
        }
      />

      <form className="mb-6 flex flex-wrap items-center gap-2">
        <Link href={`/admin/reports?date=${shift(date, -1)}`} className={btnGhost} aria-label="Previous day">
          ←
        </Link>
        <input type="date" name="date" defaultValue={date} max={today} className={input} />
        <button className={btnGhost}>Show</button>
        {date !== today && (
          <Link href={`/admin/reports?date=${shift(date, 1)}`} className={btnGhost} aria-label="Next day">
            →
          </Link>
        )}
        <Link href="/admin/reports" className="ml-2 text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline">
          Today
        </Link>
        <Link href={`/admin/reports?date=${shift(today, -1)}`} className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline">
          Yesterday
        </Link>
      </form>

      {r.missingCostLines > 0 && (
        <div className="mb-6 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
          <b>{r.missingCostLines} item line(s) sold without a buying price</b>, so profit leaves them out. Set the buying price (Cost) on:{" "}
          {r.missingCostSkus.slice(0, 8).map((m, i) => (
            <span key={m.skuId}>
              {i > 0 && ", "}
              <Link className="underline" href={`/admin/products/${m.productId}`}>
                {m.label}
              </Link>
            </span>
          ))}
          {r.missingCostSkus.length > 8 && ` and ${r.missingCostSkus.length - 8} more`}.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Net sales" value={kes(r.net)} sub={`${r.receipts} receipts · ${r.itemsSold} items`} />
        <Stat label="Gross profit" value={<span className={r.profit < 0 ? "text-brand-700" : ""}>{kes(r.profit)}</span>} sub={`${pct(margin)} margin`} />
        <Stat label="Cost of goods" value={kes(r.cost)} sub="at buying price" />
        <Stat label="Money in today" value={kes(tillTotal + repaid)} sub={repaid ? `incl. ${kes(repaid)} credit repaid` : "at the till"} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card title="Takings by payment method">
          <table className="w-full">
            <tbody className="divide-y divide-line text-sm">
              {r.takings.map((t) => (
                <tr key={t.method} className={t.method === "credit" ? "italic text-stone-500" : ""}>
                  <td className="py-2">{t.label}</td>
                  <td className="py-2 text-right text-stone-500">{t.count} sales</td>
                  <td className="py-2 text-right font-medium">{kes(t.amount)}</td>
                </tr>
              ))}
              {repaid > 0 && (
                <tr>
                  <td className="py-2">Credit repayments</td>
                  <td className="py-2 text-right text-stone-500">{r.repayments.length}</td>
                  <td className="py-2 text-right font-medium">{kes(repaid)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>

        <Card title="Credit">
          <ul className="space-y-1 text-sm">
            <li className="flex justify-between">
              <span>Sold on account today</span>
              <span className="font-medium">{kes(r.creditGiven.reduce((a, c) => a + c.amount, 0))}</span>
            </li>
            <li className="flex justify-between">
              <span>Paid back today</span>
              <span className="font-medium">{kes(repaid)}</span>
            </li>
            <li className="flex justify-between border-t border-line pt-2">
              <span>Owed to Metumi at end of day</span>
              <span className="font-semibold">{kes(r.outstanding.reduce((a, o) => a + o.balance, 0))}</span>
            </li>
          </ul>
          <Link href="/admin/credit" className="mt-3 inline-block text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline">
            Credit tracker →
          </Link>
        </Card>
      </div>

      <Card title="Profit by product" className="mt-6">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Product</th>
                <th className={th}>Size / base</th>
                <th className={`${th} text-right`}>Qty</th>
                <th className={`${th} text-right`}>Net sales</th>
                <th className={`${th} text-right`}>Cost</th>
                <th className={`${th} text-right`}>Profit</th>
                <th className={`${th} text-right`}>Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.products.map((p) => (
                <tr key={`${p.product}|${p.size}|${p.base}`}>
                  <td className={td}>
                    {p.product}
                    <div className="text-xs text-stone-500">{p.brand}</div>
                  </td>
                  <td className={td}>{[p.size, p.base].filter(Boolean).join(" · ")}</td>
                  <td className={`${td} text-right`}>{p.qty}</td>
                  <td className={`${td} text-right`}>{kes(p.net)}</td>
                  <td className={`${td} text-right`}>{p.missingCost ? <span className="text-xs text-brand-700">no buying price</span> : kes(p.cost)}</td>
                  <td className={`${td} text-right font-medium ${p.profit < 0 ? "text-brand-700" : ""}`}>{p.missingCost ? "—" : kes(p.profit)}</td>
                  <td className={`${td} text-right`}>{p.missingCost || !p.net ? "—" : pct(p.profit / p.net)}</td>
                </tr>
              ))}
              {!r.products.length && (
                <tr>
                  <td colSpan={7} className={`${td} py-8 text-center text-stone-500`}>
                    No sales on this day.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
