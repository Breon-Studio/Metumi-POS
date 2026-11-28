import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/server/auth";
import { takeLines } from "@/server/stock-take";
import { Logo } from "@/components/Logo";
import { CountScreen } from "./CountScreen";

export default async function CountPage(props: PageProps<"/count/[id]">) {
  const user = await requireUser();
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const [t] = await db.select().from(s.stockTakes).where(eq(s.stockTakes.id, id));
  if (!t) notFound();
  const lines = await takeLines(id);
  const showExpected = !t.blind;
  return (
    <div className="min-h-screen bg-cream">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-white px-4 py-3">
        <Logo className="h-8" />
        <div className="min-w-0 leading-tight">
          <div className="eyebrow">Stock take</div>
          <div className="truncate text-sm font-medium">{t.name}</div>
        </div>
        <span className="ml-auto text-xs text-stone-500">{user.name}</span>
        {user.role !== "cashier" && (
          <Link href={`/admin/stock/takes/${id}`} className="rounded border-2 border-charcoal px-2 py-1 text-[0.65rem] font-semibold uppercase">
            Review
          </Link>
        )}
      </header>
      {t.status !== "counting" ? (
        <p className="p-6 text-center text-stone-600">This stock take is {t.status}. Thank you for counting.</p>
      ) : (
        <CountScreen
          takeId={id}
          lines={lines.map((l) => ({ id: l.id, item: l.item, code: l.code, barcode: l.barcode, category: l.category, counted: l.countedQty, expected: showExpected ? l.expectedQty : null, batches: l.batches }))}
        />
      )}
    </div>
  );
}
