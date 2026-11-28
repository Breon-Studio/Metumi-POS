import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, btn, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { startTakeAction } from "./actions";

export const metadata = { title: "Stock takes" };

const STATUS: Record<string, string> = { counting: "bg-gold text-charcoal", posted: "bg-emerald-100 text-emerald-800", cancelled: "bg-stone-200 text-stone-600" };

export default async function TakesPage() {
  const [takes, cats, locs] = await Promise.all([
    db.execute(sql`
      select t.id, t.name, t.status, t.started_at, t.posted_at, t.blind, u.name started_by, l.name location,
             count(tl.id)::int lines, count(tl.counted_qty)::int counted,
             coalesce(sum(round(tl.variance_qty * coalesce(tl.unit_cost, 0))), 0)::int variance_value
      from stock_takes t left join stock_take_lines tl on tl.take_id = t.id
      left join users u on u.id = t.started_by left join locations l on l.id = t.location_id
      group by t.id, u.name, l.name order by t.started_at desc limit 50`).then((r) => r.rows as Record<string, unknown>[]),
    db.select().from(s.categories).orderBy(s.categories.sortOrder),
    db.select().from(s.locations).where(eq(s.locations.active, true)),
  ]);
  const now = new Date();
  const monthName = now.toLocaleDateString("en-KE", { month: "long", year: "numeric", timeZone: "Africa/Nairobi" });

  return (
    <>
      <PageHeader eyebrow="Stock" title="Stock takes" sub="The monthly count. Staff count on their phones while the shop keeps trading; a manager reviews the differences and posts them." />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full">
            <thead className="border-b border-line bg-cream">
              <tr>
                <th className={th}>Stock take</th>
                <th className={th}>Started</th>
                <th className={`${th} text-right`}>Counted</th>
                <th className={`${th} text-right`}>Difference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {takes.map((t) => (
                <tr key={String(t.id)} className="hover:bg-cream/60">
                  <td className={td}>
                    <span className={`mr-2 rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase ${STATUS[String(t.status)]}`}>{String(t.status)}</span>
                    <Link href={`/admin/stock/takes/${t.id}`} className="font-medium hover:text-brand-600">
                      {String(t.name)}
                    </Link>
                    <div className="text-xs text-stone-500">{String(t.location)}</div>
                  </td>
                  <td className={`${td} text-xs`}>
                    {new Date(String(t.started_at)).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}
                    <div className="text-stone-500">{String(t.started_by ?? "")}</div>
                  </td>
                  <td className={`${td} text-right`}>
                    {Number(t.counted)} / {Number(t.lines)}
                  </td>
                  <td className={`${td} text-right ${Number(t.variance_value) < 0 ? "text-brand-700" : ""}`}>{t.status === "posted" ? kes(Number(t.variance_value)) : "—"}</td>
                </tr>
              ))}
              {!takes.length && (
                <tr>
                  <td colSpan={4} className={`${td} py-12 text-center text-stone-500`}>
                    No stock takes yet. Start the first one on the right.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Card title="Start a stock take">
          <form action={startTakeAction} className="space-y-3 text-sm">
            <input name="name" required defaultValue={`${monthName} stock take`} className={`${input} w-full`} />
            <select name="locationId" className={`${input} w-full`}>
              {locs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <fieldset>
              <legend className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-stone-500">What to count (none ticked = everything)</legend>
              <div className="max-h-52 space-y-1 overflow-y-auto rounded border border-line p-2">
                {cats.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input type="checkbox" name="categoryIds" value={c.id} /> {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-start gap-2">
              <input type="checkbox" name="blind" defaultChecked className="mt-1" />
              <span>
                Blind count <span className="text-stone-500">(counters don&apos;t see what the system expects, so they count what&apos;s really there)</span>
              </span>
            </label>
            <button className={`${btn} w-full`}>Start counting</button>
            <p className="text-xs text-stone-500">Expected quantities are saved now. Sales and deliveries during the count are allowed: each count is compared with what was expected at the moment it was counted.</p>
          </form>
        </Card>
      </div>
    </>
  );
}
