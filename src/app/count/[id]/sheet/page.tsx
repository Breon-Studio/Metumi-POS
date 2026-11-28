import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/server/auth";
import { takeLines } from "@/server/stock-take";
import { Logo } from "@/components/Logo";
import { PrintButton } from "@/app/receipt/[id]/PrintButton";

/** Paper count sheets, one section per category, for counting without a phone. */
export default async function CountSheet(props: PageProps<"/count/[id]/sheet">) {
  await requireUser(["admin", "manager"]);
  const id = Number((await props.params).id);
  const [t] = await db.select().from(s.stockTakes).where(eq(s.stockTakes.id, id));
  if (!t) notFound();
  const lines = await takeLines(id);
  const cats = [...new Set(lines.map((l) => l.category))];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mx-auto max-w-[190mm] bg-white p-6 text-[11px] text-black print:p-0">
      <div className="mb-3 flex items-center gap-3 print:hidden">
        <PrintButton />
        <span className="text-xs text-stone-500">A4, portrait. Each category starts on a new page.</span>
      </div>
      {cats.map((c, ci) => (
        <section key={c} className={ci ? "break-before-page pt-6 print:pt-0" : ""}>
          <div className="mb-2 flex items-end gap-3 border-b-2 border-black pb-1">
            <Logo className="h-7" />
            <div>
              <div className="text-[9px] font-bold uppercase tracking-[0.15em]">{t.name}</div>
              <div className="font-serif text-lg leading-none">{c}</div>
            </div>
            <div className="ml-auto text-right text-[9px]">
              Counted by: ____________________
              <br />
              Date / time: __________________
            </div>
          </div>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-black text-left text-[9px] uppercase">
                <th className="py-1">Item</th>
                <th className="py-1">Code</th>
                <th className="py-1">Batches on shelf (expiry)</th>
                {!t.blind && <th className="py-1 text-right">System</th>}
                <th className="w-20 py-1 text-right">Counted</th>
              </tr>
            </thead>
            <tbody>
              {lines
                .filter((l) => l.category === c)
                .map((l) => (
                  <tr key={l.id} className="border-b border-stone-300">
                    <td className="py-1.5 pr-2">{l.item}</td>
                    <td className="py-1.5 pr-2 font-mono text-[9px]">{l.code}</td>
                    <td className="py-1.5 pr-2 text-[9px]">
                      {l.batches.map((b, i) => (
                        <span key={i} className={b.expiresOn && b.expiresOn < today ? "font-bold underline" : ""}>
                          {i ? ", " : ""}
                          {b.batchNo ?? "—"} ({b.expiresOn}
                          {b.expiresOn && b.expiresOn < today ? " EXPIRED" : ""})
                        </span>
                      ))}
                    </td>
                    {!t.blind && <td className="py-1.5 text-right">{l.expectedQty}</td>}
                    <td className="py-1.5">
                      <div className="ml-auto h-5 w-16 border border-black" />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
