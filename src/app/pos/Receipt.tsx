"use client";

import type { CompletedSale } from "./types";
import { lineTotal } from "./types";
import { kes } from "@/lib/units";

const CHART: Record<string, string> = { crown: "Crown", duracoat: "DuraCoat" };

export function Receipt({ sale, location, onClose }: { sale: CompletedSale; location: string; onClose: () => void }) {
  const tendered = sale.payments.reduce((a, p) => a + (p.tendered ?? p.amount), 0);
  const change = Math.max(0, tendered - sale.total);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-sm rounded-lg bg-white shadow-xl">
        <div className="space-y-1 p-5 text-center">
          <div className="text-sm text-stone-500">{sale.synced ? "Sale saved" : "Sale saved on this till: will sync when back online"}</div>
          <div className="font-serif text-4xl">{change > 0 ? `Change ${kes(change)}` : kes(sale.total)}</div>
        </div>

        <div className="print-area mx-5 max-h-[50vh] overflow-y-auto rounded border border-dashed p-3 font-mono text-[11px] leading-snug">
          <div className="text-center">
            <div className="text-sm font-bold">METUMI PAINTS CENTRE</div>
            <div>{location}</div>
            <div>Tel 0759 169 436</div>
          </div>
          <div className="my-2 border-t border-dashed" />
          <div>Receipt: {sale.number}</div>
          <div>{new Date(sale.soldAt).toLocaleString("en-KE")}</div>
          <div>Served by: {sale.cashier}</div>
          {sale.customerName && <div>Customer: {sale.customerName}</div>}
          <div className="my-2 border-t border-dashed" />
          {sale.lines.map((l) => (
            <div key={l.key} className="mb-1.5">
              <div>{l.description}</div>
              {l.colour && (
                <div>
                  Colour: {l.colour.name}{l.colour.chart ? ` (${CHART[l.colour.chart] ?? ""} ${l.colour.code})` : ""}
                </div>
              )}
              <div className="flex justify-between">
                <span>
                  {l.qty} × {(l.unitPrice + l.tintFee).toLocaleString()}
                </span>
                <span>{lineTotal(l).toLocaleString()}</span>
              </div>
            </div>
          ))}
          <div className="my-2 border-t border-dashed" />
          {sale.discount > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span>-{sale.discount.toLocaleString()}</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold">
            <span>TOTAL KES</span>
            <span>{sale.total.toLocaleString()}</span>
          </div>
          {sale.payments.map((p, i) => (
            <div key={i} className="flex justify-between">
              <span>
                {p.method === "cash" ? "Cash" : p.method === "card" ? "Card" : p.method === "credit" ? "On account" : "M-Pesa"} {p.reference ?? ""}
              </span>
              <span>{(p.tendered ?? p.amount).toLocaleString()}</span>
            </div>
          ))}
          {change > 0 && (
            <div className="flex justify-between">
              <span>Change</span>
              <span>{change.toLocaleString()}</span>
            </div>
          )}
          {sale.customerBalance != null && sale.customerBalance !== 0 && (
            <div className="mt-1 flex justify-between font-bold">
              <span>Account balance</span>
              <span>{sale.customerBalance.toLocaleString()}</span>
            </div>
          )}
          <div className="my-2 border-t border-dashed" />
          <div className="text-center">Keep this receipt: tint codes let us match your colour again.</div>
        </div>

        <div className="grid grid-cols-2 gap-2 p-5">
          <button onClick={() => window.print()} className="rounded border-2 border-charcoal py-3 text-sm font-semibold uppercase tracking-[0.08em] text-charcoal hover:bg-charcoal hover:text-white">
            Print
          </button>
          <button autoFocus onClick={onClose} className="rounded bg-brand-600 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700">
            New sale
          </button>
        </div>
      </div>
    </div>
  );
}
