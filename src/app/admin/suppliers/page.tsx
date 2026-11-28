import Link from "next/link";
import { Card, PageHeader, Stat, btn, input, td, th } from "@/components/ui";
import { kes } from "@/lib/units";
import { supplierSummaries } from "@/server/suppliers";
import { addSupplier } from "./actions";
import { displayPhone } from "@/server/customers";
import { BRAND } from "@brand/brand";

export const metadata = { title: "Suppliers" };

const fmt = (d: Date | null) => (d ? d.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" }) : "—");

export default async function SuppliersPage(props: PageProps<"/admin/suppliers">) {
  const sp = await props.searchParams;
  const showArchived = sp.archived === "1";
  const all = await supplierSummaries(true);
  const list = all.filter((x) => (showArchived ? !x.active : x.active)).sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
  const active = all.filter((x) => x.active);
  const owed = active.reduce((a, x) => a + x.owed, 0);
  const overdue = active.reduce((a, x) => a + x.overdue, 0);
  const dueSoon = active.reduce((a, x) => a + x.dueSoon, 0);
  const paid30 = all.reduce((a, x) => a + x.paid30, 0);
  const archivedCount = all.length - active.length;

  return (
    <>
      <PageHeader eyebrow="Purchasing" title="Suppliers" sub={`Who ${BRAND.shortName} buys from, what's owed to each, and what's due.`} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Owed to suppliers" value={kes(owed)} sub={`${active.filter((x) => x.owed > 0).length} suppliers`} />
        <Stat label="Overdue" value={<span className={overdue > 0 ? "text-brand-700" : ""}>{kes(overdue)}</span>} sub="past the supplier's terms" />
        <Stat label="Due in the next 7 days" value={kes(dueSoon)} />
        <Stat label="Paid in the last 30 days" value={kes(paid30)} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div>
          <div className="mb-3 flex gap-2">
            <Link
              href="/admin/suppliers"
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${!showArchived ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600"}`}
            >
              Active {active.length}
            </Link>
            {archivedCount > 0 && (
              <Link
                href="/admin/suppliers?archived=1"
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.06em] ${showArchived ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-[#444] hover:border-brand-600"}`}
              >
                Removed {archivedCount}
              </Link>
            )}
          </div>
          <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
            <table className="w-full">
              <thead className="border-b border-line bg-cream">
                <tr>
                  <th className={th}>Supplier</th>
                  <th className={th}>Terms</th>
                  <th className={th}>Last delivery</th>
                  <th className={`${th} text-right`}>Next due</th>
                  <th className={`${th} text-right`}>Overdue</th>
                  <th className={`${th} text-right`}>Owed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((x) => (
                  <tr key={x.id} className="hover:bg-cream/60">
                    <td className={td}>
                      <Link href={`/admin/suppliers/${x.id}`} className="font-medium hover:text-brand-600">
                        {x.name}
                      </Link>
                      <div className="text-xs text-stone-500">{[x.contactName, displayPhone(x.phone)].filter(Boolean).join(" · ") || "—"}</div>
                    </td>
                    <td className={td}>{x.termsDays ? `${x.termsDays} days` : "On delivery"}</td>
                    <td className={td}>{fmt(x.lastDelivery)}</td>
                    <td className={`${td} text-right`}>{x.owed > 0 ? fmt(x.oldestDue) : "—"}</td>
                    <td className={`${td} text-right ${x.overdue > 0 ? "font-semibold text-brand-700" : "text-stone-400"}`}>{x.overdue > 0 ? kes(x.overdue) : "—"}</td>
                    <td className={`${td} text-right font-semibold`}>{x.owed !== 0 ? kes(x.owed) : <span className="font-normal text-stone-400">Paid up</span>}</td>
                  </tr>
                ))}
                {!list.length && (
                  <tr>
                    <td colSpan={6} className={`${td} py-10 text-center text-stone-500`}>
                      {showArchived ? "No removed suppliers." : "No suppliers yet. Add one here or while receiving a delivery."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <Card title="Add a supplier">
          <form action={addSupplier} className="space-y-2.5 text-sm">
            <input name="name" required placeholder={`Company name, e.g. ${BRAND.examples.supplier}`} className={`${input} w-full`} />
            <input name="contactName" placeholder="Contact person / sales rep" className={`${input} w-full`} />
            <input name="phone" placeholder="Phone" inputMode="tel" className={`${input} w-full`} />
            <input name="email" type="email" placeholder="Email" className={`${input} w-full`} />
            <input name="paymentDetails" placeholder="How to pay: paybill / bank account" className={`${input} w-full`} />
            <label className="flex items-center gap-2">
              Pays in
              <input name="termsDays" type="number" min={0} defaultValue={30} className={`${input} w-20`} />
              days (0 = on delivery)
            </label>
            <button className={`${btn} w-full`}>Add supplier</button>
          </form>
        </Card>
      </div>
    </>
  );
}
