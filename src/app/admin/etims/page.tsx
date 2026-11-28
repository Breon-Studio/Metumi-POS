import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Card, PageHeader, Stat, btn, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { etimsConfig, etimsConfigProblems, receiptBusiness } from "@/server/etims/config";
import { etimsCounts } from "@/server/etims";
import { retryAllEtims } from "./actions";
import { BRAND } from "@brand/brand";

export const metadata = { title: "KRA eTIMS" };

type Row = { id: string; number: string; sold_at: string; total: number; etims_status: string; etims_error: string | null; etims_attempts: number };

export default async function EtimsPage() {
  const c = etimsConfig();
  const biz = receiptBusiness();
  const problems = etimsConfigProblems();
  const counts = await etimsCounts();
  const waiting = (
    await db.execute(sql`
      select id, number, sold_at, total, etims_status, etims_error, etims_attempts from sales
      where etims_status in ('pending','signing','failed') and status in ('completed','fulfilled')
      order by sold_at limit 100`)
  ).rows as Row[];

  return (
    <>
      <PageHeader eyebrow="KRA" title="eTIMS tax invoices" sub="Every till sale and every collected web order is signed by KRA eTIMS and printed as a tax invoice." />

      {c.mode === "test" && (
        <p className="mb-4 rounded-lg border border-gold/50 bg-gold/15 px-4 py-3 text-sm">
          <b>Test mode.</b> Signatures are simulated and receipts are marked &ldquo;TEST MODE: NOT A VALID TAX INVOICE&rdquo;. Switch to live once
          {BRAND.shortName}&apos;s eTIMS integrator has issued the device credentials (see below).
        </p>
      )}
      {c.mode === "off" && <p className="mb-4 rounded-lg bg-stone-100 px-4 py-3 text-sm">eTIMS is off. Receipts print as plain sales receipts.</p>}
      {problems.length > 0 && (
        <p className="mb-4 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
          Live mode is missing: {problems.join(", ")}. Sales will wait as &ldquo;pending&rdquo; until these are set.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Signed today" value={counts.signed_today} sub={`${counts.signed.toLocaleString()} signed in total`} />
        <Stat label="Waiting for KRA" value={<span className={counts.pending ? "text-amber-700" : ""}>{counts.pending}</span>} sub="retried automatically" />
        <Stat label="Rejected" value={<span className={counts.failed ? "text-brand-700" : ""}>{counts.failed}</span>} sub="need a fix, then retry" />
        <Stat label="Items registered" value={`${counts.registered} / ${counts.total}`} sub={`${counts.credit_notes} credit notes issued`} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card title="Sales not yet signed">
          {waiting.length ? (
            <>
              <form action={retryAllEtims} className="mb-3">
                <button className={btn}>Retry all now</button>
              </form>
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Receipt</th>
                    <th className={th}>When</th>
                    <th className={th}>Problem</th>
                    <th className={`${th} text-right`}>Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {waiting.map((r) => (
                    <tr key={r.id}>
                      <td className={td}>
                        <Link href={`/admin/sales/${r.id}`} className="font-mono hover:text-brand-600">
                          {r.number}
                        </Link>
                      </td>
                      <td className={td}>{new Date(r.sold_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td>
                      <td className={`${td} text-xs ${r.etims_status === "failed" ? "text-brand-700" : "text-stone-500"}`}>
                        {r.etims_error ?? "Waiting"} {r.etims_attempts > 1 && `(${r.etims_attempts} tries)`}
                      </td>
                      <td className={`${td} text-right`}>{kes(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="text-sm text-stone-500">All sales are signed.</p>
          )}
        </Card>

        <Card title="Connection">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-stone-500">Mode</dt>
            <dd className="font-medium capitalize">{c.mode}</dd>
            <dt className="text-stone-500">KRA PIN</dt>
            <dd className="font-mono">{biz.pin || "—"}</dd>
            <dt className="text-stone-500">Branch</dt>
            <dd className="font-mono">{c.branchId}</dd>
            <dt className="text-stone-500">VAT</dt>
            <dd>{c.vatRegistered ? "Registered: 16% shown on receipts" : "Not registered"}</dd>
            <dt className="text-stone-500">Integrator</dt>
            <dd className="break-all">{c.baseUrl || "—"}</dd>
          </dl>
          <p className="mt-4 text-xs text-stone-500">
            To go live: set <code>ETIMS_MODE=live</code>, <code>ETIMS_BASE_URL</code>, <code>ETIMS_PIN</code>, <code>ETIMS_CMC_KEY</code>,
            <code> ETIMS_DEVICE_SERIAL</code> and the integrator&apos;s <code>ETIMS_API_KEY</code>, then redeploy. Items register with KRA the
            first time they&apos;re sold.
          </p>
        </Card>
      </div>
    </>
  );
}
