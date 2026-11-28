import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PageHeader } from "@/components/ui";
import { toLocal } from "@/server/deals";
import { DealForm } from "../DealForm";
import { blankDraft, formProps } from "../form-data";

export const metadata = { title: "New deal" };

export default async function NewDealPage(props: PageProps<"/admin/deals/new">) {
  const sp = await props.searchParams;
  const draft = blankDraft();
  // "clear with a deal" from the shelf-life page: one item, until it expires
  const sku = Number(sp.sku);
  if (Number.isInteger(sku) && sku > 0) {
    const [k] = (
      await db.execute(sql`select p.name || ' ' || k.label || coalesce(' ' || pb.name, '') item from skus k join products p on p.id = k.product_id left join product_bases pb on pb.id = k.base_id where k.id = ${sku}`)
    ).rows as { item: string }[];
    if (k) {
      const until = typeof sp.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.until) ? `${sp.until}T20:00` : draft.endsAt;
      Object.assign(draft, { name: `Clearance: ${k.item}`, badge: "CLEARANCE", scope: "skus", targetIds: [sku], kind: "percent", value: 20, startsAt: clearanceStart(), endsAt: until });
    }
  }
  const p = await formProps(draft);
  return (
    <>
      <PageHeader eyebrow="Deals" title="New deal" sub={<Link href="/admin/deals" className="underline">All deals</Link>} />
      <DealForm {...p} />
    </>
  );
}

/** starts straight away (now, Nairobi time) */
function clearanceStart() {
  return toLocal(new Date());
}
