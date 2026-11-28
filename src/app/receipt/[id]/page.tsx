import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth";
import { receiptDataFor } from "@/server/receipt-data";
import { TaxReceipt } from "@/components/TaxReceipt";
import { PrintButton } from "./PrintButton";

export const metadata: Metadata = { title: "Receipt" };

/** Printable copy of a sale's eTIMS tax invoice (80 mm). Outside /admin so it prints without the sidebar. */
export default async function ReceiptPage(props: PageProps<"/receipt/[id]">) {
  await requireUser(["admin", "manager", "cashier"]);
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await receiptDataFor(id, true);
  if (!data) notFound();
  return (
    <div className="min-h-screen bg-cream py-8">
      <div className="mx-auto mb-4 flex w-[80mm] justify-between gap-2 print:hidden">
        <PrintButton />
      </div>
      <div className="print-area mx-auto w-[80mm] bg-white p-[4mm] shadow-card">
        <TaxReceipt r={data} />
      </div>
    </div>
  );
}
