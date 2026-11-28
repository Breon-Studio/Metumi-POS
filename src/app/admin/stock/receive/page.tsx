import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { PageHeader } from "@/components/ui";
import { ReceiveForm } from "./ReceiveForm";
import { supplierSummaries } from "@/server/suppliers";

export const metadata = { title: "Receive stock" };

export default async function ReceivePage() {
  const locations = await db.select({ id: s.locations.id, name: s.locations.name }).from(s.locations).where(eq(s.locations.active, true));
  const suppliers = (await supplierSummaries()).map((x) => ({ id: x.id, name: x.name, termsDays: x.termsDays, owed: x.owed, overdue: x.overdue }));
  const skus = (
    await db.execute(sql`
      select k.id, k.code, k.barcode, p.name || ' · ' || k.label || coalesce(' · ' || b.name, '') as label, k.cost
      from skus k join products p on p.id=k.product_id left join product_bases b on b.id=k.base_id
      where k.active and p.active and k.stock_from_sku_id is null
      order by p.name, b.tier nulls first, k.sort_order`)
  ).rows as { id: number; code: string; barcode: string | null; label: string; cost: number | null }[];
  return (
    <>
      <PageHeader eyebrow="Inventory" title="Receive delivery" sub="Add what arrived from the supplier. Stock goes up as soon as you save." />
      <ReceiveForm locations={locations} suppliers={suppliers} skus={skus} />
    </>
  );
}
