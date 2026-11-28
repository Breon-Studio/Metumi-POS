import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, Stat, btn, btnGhost, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { takeLines, takeTotals } from "@/server/stock-take";
import { fmtDay } from "@/server/batches";
import { cancelTakeAction, postTakeAction } from "../actions";

export const metadata = { title: "Stock take" };

const n = (x: number | null) => (x == null ? "—" : x.toLocaleString("en-KE", { maximumFractionDigits: 2 }));

export default async function TakePage(props: PageProps<"/admin/stock/takes/[id]">) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await props.searchParams;
  const [t] = await db.select().from(s.stockTakes).where(eq(s.stockTakes.id, id));
  if (!t) notFound();
  const lines = await takeLines(id);
  const tot = takeTotals(lines);
  const pct = tot.lines ? Math.round((tot.counted / tot.lines) * 100) : 0;
  const diffs = lines.filter((l) => l.varianceQty).sort((a, b) => Math.abs(b.varianceValue ?? 0) - Math.abs(a.varianceValue ?? 0));
  const today = new Date().toISOString().slice(0, 10);
  const expired = lines.flatMap((l) => l.batches.filter((b) => b.expiresOn && b.expiresOn < today).map((b) => ({ l, b })));
  const open = t.status === "counting";

  return (
    <>
      <PageHeader
        eyebrow={`Stock take · ${t.status}`}
        title={t.name}
        sub={
          <>
            Started {t.startedAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}
            {t.postedAt && ` · posted ${t.postedAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}`} · {t.blind ? "blind count" : "counters see expected quantities"} ·{" "}
            <Link href="/admin/stock/takes" className="underline">
              all stock takes
            </Link>
          </>
        }
        actions={
          <>
            {open && (
              <Link href={`/count/${id}`} className={btn}>
                Open counting screen
              </Link>
            )}
            <Link href={`/count/${id}/sheet`} className={btnGhost}>
              Print count sheets
            </Link>
            <a href={`/api/admin/reports/stock-take?id=${id}`} className={btnGhost}>
              Excel
            </a>
          </>
        }
      />
      {sp.posted && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">Posted. Stock levels now match the count; the differences show as &quot;Stock take&quot; in each item&apos;s history and in the monthly stock report.</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Counted" value={`${pct}%`} sub={`${tot.counted} of ${tot.lines} items`} />
        <Stat label="Short" value={<span className={tot.shortValue ? "text-brand-700" : ""}>{kes(tot.shortValue)}</span>} sub={`${tot.short} item(s) fewer than expected`} />
        <Stat label="Over" value={kes(tot.overValue)} sub={`${tot.over} item(s) more than expected`} />
        <Stat label="Net difference" value={<span className={tot.netValue < 0 ? "text-brand-700" : ""}>{kes(tot.netValue)}</span>} sub={`${tot.matched} matched exactly · at buying price`} />
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-line">
        <div className="h-full bg-brand-600" style={{ width: `${pct}%` }} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card title={`Differences (${diffs.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Item</th>
                  <th className={`${th} text-right`}>Expected</th>
                  <th className={`${th} text-right`}>Counted</th>
                  <th className={`${th} text-right`}>Difference</th>
                  <th className={`${th} text-right`}>Value</th>
                  <th className={th}>Counted by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {diffs.map((l) => (
                  <tr key={l.id}>
                    <td className={td}>
                      <Link href={`/admin/stock/${l.skuId}`} className="hover:text-brand-600">
                        {l.item}
                      </Link>
                      <div className="text-xs text-stone-500">{l.category}</div>
                    </td>
                    <td className={`${td} text-right`}>{n(l.expectedQty)}</td>
                    <td className={`${td} text-right`}>{n(l.countedQty)}</td>
                    <td className={`${td} text-right font-semibold ${(l.varianceQty ?? 0) < 0 ? "text-brand-700" : "text-emerald-700"}`}>
                      {(l.varianceQty ?? 0) > 0 ? "+" : ""}
                      {n(l.varianceQty)}
                    </td>
                    <td className={`${td} text-right`}>{kes(l.varianceValue ?? 0)}</td>
                    <td className={`${td} text-xs text-stone-500`}>{l.countedBy}</td>
                  </tr>
                ))}
                {!diffs.length && (
                  <tr>
                    <td colSpan={6} className={`${td} py-8 text-center text-stone-500`}>
                      {tot.counted ? "Every counted item matches." : "Nothing counted yet."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="space-y-4">
          {open && (
            <Card title="Post the stock take">
              <p className="text-sm text-stone-600">
                Posting sets stock to what was counted. {tot.lines - tot.counted > 0 && <b>{tot.lines - tot.counted} item(s) not counted will be left as they are.</b>} This can&apos;t be undone (a later count can correct it).
              </p>
              <form action={postTakeAction} className="mt-3">
                <input type="hidden" name="id" value={id} />
                <button disabled={!tot.counted} className={`${btn} w-full`}>
                  Post {tot.counted} count(s)
                </button>
              </form>
              <form action={cancelTakeAction} className="mt-2">
                <input type="hidden" name="id" value={id} />
                <button className="w-full text-xs text-stone-500 underline">Cancel this stock take</button>
              </form>
            </Card>
          )}
          <Card title="Expired on the shelf">
            {expired.length ? (
              <ul className="space-y-1 text-sm">
                {expired.slice(0, 15).map(({ l, b }, i) => (
                  <li key={i}>
                    {l.item} <span className="text-xs text-stone-500">· batch {b.batchNo ?? "—"} · expired {fmtDay(b.expiresOn)} · {b.qtyLeft}</span>
                  </li>
                ))}
                <li>
                  <Link href="/admin/stock/expiry?view=expired" className="text-xs font-semibold text-brand-700 underline">
                    write them off on the shelf-life page
                  </Link>
                </li>
              </ul>
            ) : (
              <p className="text-sm text-stone-500">No expired batches among these items.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
