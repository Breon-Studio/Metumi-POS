import Link from "next/link";
import { Card, PageHeader, Stat, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { expiryState, fmtDay, listBatches, untrackedStock } from "@/server/batches";
import { writeOffBatch } from "../actions";
import { ExpiryChip } from "../ExpiryChip";

export const metadata = { title: "Shelf life" };

const VIEWS = [
  ["attention", "Needs attention"],
  ["expired", "Expired"],
  ["30", "Within 30 days"],
  ["90", "Within 90 days"],
  ["all", "All batches"],
] as const;
const n = (x: number) => x.toLocaleString("en-KE", { maximumFractionDigits: 2 });

export default async function ExpiryPage(props: PageProps<"/admin/stock/expiry">) {
  const sp = await props.searchParams;
  const view = VIEWS.some(([v]) => v === sp.view) ? String(sp.view) : "attention";
  const [batches, untracked] = await Promise.all([listBatches({ onlyLeft: true }), untrackedStock()]);
  const bucket = (k: string) => batches.filter((b) => expiryState(b.daysLeft) === k);
  const sum = (bs: typeof batches) => ({ qty: bs.reduce((a, b) => a + b.qtyLeft, 0), value: bs.reduce((a, b) => a + b.value, 0) });
  const expired = sum(bucket("expired"));
  const d30 = sum(bucket("30"));
  const d90 = sum(bucket("90"));
  const risk = batches.filter((b) => b.atRisk > 0 && (b.daysLeft ?? 0) >= 0);
  const riskValue = risk.reduce((a, b) => a + Math.round(b.atRisk * (b.unitCost ?? 0)), 0);
  const noDate = bucket("none");
  const shown =
    view === "all"
      ? batches
      : view === "attention"
        ? batches.filter((b) => ["expired", "30", "90"].includes(expiryState(b.daysLeft)) || b.atRisk > 0)
        : view === "90"
          ? batches.filter((b) => ["30", "90"].includes(expiryState(b.daysLeft)))
          : bucket(view);

  return (
    <>
      <PageHeader
        eyebrow="Stock"
        title="Shelf life"
        sub="Every batch on the shelf, first to expire first. Sales take from the batch that expires soonest, so this shows what's really left."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Expired, still on the shelf" value={<span className={expired.qty ? "text-brand-700" : ""}>{n(expired.qty)}</span>} sub={`${kes(expired.value)} at cost: pull and write off`} />
        <Stat label="Expiring within 30 days" value={n(d30.qty)} sub={kes(d30.value)} />
        <Stat label="Within 31–90 days" value={n(d90.qty)} sub={kes(d90.value)} />
        <Stat label="Won't sell in time" value={<span className={risk.length ? "text-brand-700" : ""}>{kes(riskValue)}</span>} sub={`${risk.length} batch(es) at the current selling rate`} />
      </div>

      <div className="mb-4 mt-6 flex flex-wrap gap-2">
        {VIEWS.map(([v, label]) => (
          <Link
            key={v}
            href={`/admin/stock/expiry?view=${v}`}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${view === v ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600 hover:text-brand-600"}`}
          >
            {label}
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
        <table className="w-full">
          <thead className="border-b border-line bg-cream">
            <tr>
              <th className={th}>Item</th>
              <th className={th}>Batch</th>
              <th className={th}>Expiry</th>
              <th className={`${th} text-right`}>Received</th>
              <th className={`${th} text-right`}>Sold</th>
              <th className={`${th} text-right`}>Left</th>
              <th className={`${th} text-right`}>Value</th>
              <th className={th}>Outlook</th>
              <th className={th}>Act</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((b) => (
              <tr key={b.id} className="align-top hover:bg-cream/60">
                <td className={td}>
                  <Link href={`/admin/stock/${b.skuId}`} className="font-medium hover:text-brand-600">
                    {b.item}
                  </Link>
                  <div className="text-xs text-stone-500">{b.category}</div>
                </td>
                <td className={td}>
                  <Link href={`/admin/stock/batches/${b.id}`} className="font-mono text-xs underline">
                    {b.batchNo ?? `#${b.id}`}
                  </Link>
                  <div className="text-xs text-stone-500">
                    {fmtDay(b.receivedAt.toISOString().slice(0, 10))}
                    {b.supplier && ` · ${b.supplier}`}
                  </div>
                </td>
                <td className={td}>
                  <div className="text-sm">{fmtDay(b.expiresOn)}</div>
                  <ExpiryChip days={b.daysLeft} />
                </td>
                <td className={`${td} text-right`}>{n(b.qtyIn)}</td>
                <td className={`${td} text-right`}>{n(b.sold)}</td>
                <td className={`${td} text-right font-semibold`}>{n(b.qtyLeft)}</td>
                <td className={`${td} text-right`}>{kes(b.value)}</td>
                <td className={`${td} text-xs`}>
                  {b.daysLeft != null && b.daysLeft < 0
                    ? "Expired: take off the shelf"
                    : b.atRisk > 0
                      ? <span className="text-brand-700">{n(b.atRisk)} won&apos;t sell before expiry at {n(Math.round(b.ratePerDay * 30 * 10) / 10)}/month</span>
                      : b.ratePerDay
                        ? `Sells ${n(Math.round(b.ratePerDay * 30 * 10) / 10)}/month: on track`
                        : <span className="text-stone-500">No sales in 60 days</span>}
                </td>
                <td className={`${td} text-xs`}>
                  {b.daysLeft != null && b.daysLeft < 0 ? (
                    <form action={writeOffBatch} className="flex items-center gap-1">
                      <input type="hidden" name="batchId" value={b.id} />
                      <input type="hidden" name="reason" value="expired" />
                      <input name="qty" type="number" step="any" min="0" max={b.qtyLeft} defaultValue={b.qtyLeft} className={`${input} w-16 px-2 py-1 text-xs`} />
                      <button className="font-semibold text-brand-700 underline">write off</button>
                    </form>
                  ) : (b.daysLeft != null && b.daysLeft <= 90) || b.atRisk > 0 ? (
                    <Link href={`/admin/deals/new?sku=${b.skuId}&until=${b.expiresOn ?? ""}`} className="font-semibold text-brand-700 underline">
                      clear with a deal
                    </Link>
                  ) : null}
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={9} className={`${td} py-12 text-center text-stone-500`}>
                  {view === "attention" ? "Nothing needs attention: no batch is expired, close to expiry, or selling too slowly to clear in time." : "No batches here."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card title="How batches work">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-stone-700">
            <li>Each delivery is a batch. Type the batch number and expiry date from the tin on the Receive stock page.</li>
            <li>Every sale takes from the batch that expires first, so serve the oldest tins first and the shelf will match this page.</li>
            <li>Voided sales put tins back into the batch they came from.</li>
            <li>Write off expired tins here; they appear as &quot;Expired&quot; in the monthly stock report.</li>
          </ul>
        </Card>
        <Card title="Not tracked yet">
          <p className="text-sm text-stone-700">
            {noDate.length} batch(es) have no expiry date ({n(sum(noDate).qty)} units), and {untracked.length} item(s) have {n(untracked.reduce((a, u) => a + u.qty, 0))} units on hand that
            arrived before batches were recorded. They are counted in stock as normal; add expiry dates on the next delivery or at the monthly stock take.
          </p>
        </Card>
      </div>
    </>
  );
}
