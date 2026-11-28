"use client";

import { useEffect, useMemo, useState } from "react";
import type { CatProduct, CompletedSale } from "./types";
import { lineTotal } from "./types";
import { kes } from "@/lib/units";
import { effectiveTaxType } from "@/lib/tax";
import { TaxReceipt, type ReceiptBusinessInfo, type ReceiptData } from "@/components/TaxReceipt";

const CHART: Record<string, string> = { crown: "Crown", duracoat: "DuraCoat" };
const PAY_LABEL: Record<string, string> = { cash: "Cash", card: "Card", credit: "On account", mpesa_stk: "M-Pesa", mpesa_manual: "M-Pesa" };

/** After a sale: change due, and the eTIMS tax invoice ready to print. */
export function Receipt({
  sale,
  business,
  products,
  onClose,
}: {
  sale: CompletedSale;
  business: ReceiptBusinessInfo;
  products: CatProduct[];
  onClose: () => void;
}) {
  const tendered = sale.payments.reduce((a, p) => a + (p.tendered ?? p.amount), 0);
  const change = Math.max(0, tendered - sale.total);
  const [etims, setEtims] = useState({ status: sale.etimsStatus, data: sale.etims ?? null });

  // KRA hasn't answered yet: keep asking for a little while (works once a sale made offline has synced)
  useEffect(() => {
    if (etims.status === "signed" || etims.status === "off") return;
    let tries = 0;
    const t = setInterval(async () => {
      tries++;
      try {
        const r = await fetch(`/api/pos/sales/${sale.id}/etims`, { cache: "no-store" });
        if (r.ok) {
          const j = await r.json();
          if (j.status === "signed") {
            setEtims({ status: "signed", data: j.data });
            clearInterval(t);
          }
        }
      } catch {
        /* offline */
      }
      if (tries >= 12) clearInterval(t);
    }, 3000);
    return () => clearInterval(t);
  }, [etims.status, sale.id]);

  const taxOf = useMemo(() => new Map(products.map((p) => [p.id, p.taxType])), [products]);
  const data: ReceiptData = {
    business,
    number: sale.number,
    soldAt: sale.soldAt,
    cashier: sale.cashier,
    customer: sale.customerName ? { name: sale.customerName, phone: sale.customerPhone, kraPin: sale.customerKraPin } : null,
    lines: sale.lines.map((l) => ({
      description: l.description,
      colour: l.colour ? `${l.colour.name}${l.colour.chart ? ` (${CHART[l.colour.chart] ?? ""} ${l.colour.code})` : ""}` : null,
      qty: l.qty,
      unitPrice: l.unitPrice + l.tintFee,
      total: lineTotal(l),
      taxType: effectiveTaxType(taxOf.get(l.productId), business.vatRegistered),
      priceNote: l.priceNote ?? null,
      listPrice: l.priceRule && l.listPrice != null ? l.listPrice + l.tintFee : null,
    })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total,
    payments: sale.payments.map((p) => ({ label: `${PAY_LABEL[p.method] ?? p.method}${p.reference ? ` ${p.reference}` : ""}`, amount: p.tendered ?? p.amount })),
    change,
    accountBalance: sale.customerBalance,
    etimsStatus: etims.status,
    etims: etims.data,
  };
  const waiting = business.etimsMode !== "off" && etims.status !== "signed";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-sm rounded-lg bg-white shadow-xl">
        <div className="space-y-1 p-5 text-center">
          <div className="text-sm text-stone-500">{sale.synced ? "Sale saved" : "Sale saved on this till: will sync when back online"}</div>
          <div className="font-serif text-4xl">{change > 0 ? `Change ${kes(change)}` : kes(sale.total)}</div>
          {business.etimsMode !== "off" && (
            <div className={`text-xs font-semibold ${waiting ? "text-amber-700" : "text-emerald-700"}`}>
              {waiting ? (sale.synced ? "Waiting for KRA eTIMS signature…" : "KRA signature after the till reconnects") : "Signed by KRA eTIMS ✓"}
            </div>
          )}
        </div>

        <div className="print-area mx-5 max-h-[52vh] overflow-y-auto rounded border border-dashed p-3">
          <TaxReceipt r={data} />
        </div>

        <div className="grid grid-cols-2 gap-2 p-5">
          <button onClick={() => window.print()} className="rounded border-2 border-charcoal py-3 text-sm font-semibold uppercase tracking-[0.08em] text-charcoal hover:bg-charcoal hover:text-white">
            {waiting ? "Print anyway" : "Print"}
          </button>
          <button autoFocus onClick={onClose} className="rounded bg-brand-600 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700">
            New sale
          </button>
        </div>
      </div>
    </div>
  );
}
