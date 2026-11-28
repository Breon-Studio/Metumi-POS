"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { receiveStock } from "../actions";
import { btn, btnGhost, input } from "@/components/ui";
import { kes } from "@/lib/units";
import { BRAND } from "@brand/brand";

type Sku = { id: number; code: string; barcode: string | null; label: string; cost: number | null };
type Line = { skuId: number; qty: number; unitCost: number | null; batchNo?: string; expiresOn?: string };
type Supplier = { id: number; name: string; termsDays: number; owed: number; overdue: number };

const NEW = "new";

export function ReceiveForm({ locations, suppliers, skus }: { locations: { id: number; name: string }[]; suppliers: Supplier[]; skus: Sku[] }) {
  const [locationId, setLocationId] = useState(locations[0]?.id);
  const [supplierChoice, setSupplierChoice] = useState<string>("");
  const [newSup, setNewSup] = useState({ name: "", phone: "", termsDays: 30 });
  const [settlement, setSettlement] = useState<"account" | "paid">("account");
  const [payMethod, setPayMethod] = useState<"bank" | "mpesa" | "cash" | "cheque">("mpesa");
  const [payReference, setPayReference] = useState("");
  const [today] = useState(() => Date.now());
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(skus.map((k) => [k.id, k])), [skus]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return skus.filter((k) => k.label.toLowerCase().includes(t) || k.code.toLowerCase().includes(t) || k.barcode === q.trim()).slice(0, 12);
  }, [q, skus]);

  const add = (k: Sku) => {
    setLines((ls) => (ls.some((l) => l.skuId === k.id) ? ls : [...ls, { skuId: k.id, qty: 1, unitCost: k.cost }]));
    setQ("");
  };
  const total = lines.reduce((a, l) => a + l.qty * (l.unitCost ?? 0), 0);
  const supplier = suppliers.find((x) => String(x.id) === supplierChoice) ?? null;
  const terms = supplier?.termsDays ?? (supplierChoice === NEW ? newSup.termsDays : 0);
  const due = new Date(today + terms * 86400_000).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
  const missingCost = lines.filter((l) => l.unitCost == null).length;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg border border-line bg-white p-4 shadow-card">
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs font-semibold uppercase tracking-[0.08em] text-stone-500">
            Supplier
            <select value={supplierChoice} onChange={(e) => setSupplierChoice(e.target.value)} className={`${input} mt-1 w-full font-normal normal-case tracking-normal text-charcoal`} aria-label="Supplier">
              <option value="">No supplier (own purchase / stock found)</option>
              {suppliers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {x.owed > 0 ? ` (owed KES ${x.owed.toLocaleString("en-KE")})` : ""}
                </option>
              ))}
              <option value={NEW}>+ Add a new supplier…</option>
            </select>
          </label>
          <label className="text-xs font-semibold uppercase tracking-[0.08em] text-stone-500">
            Invoice / delivery note
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. CPK-INV-20431" className={`${input} mt-1 w-full font-normal normal-case tracking-normal text-charcoal`} />
          </label>
          <label className="text-xs font-semibold uppercase tracking-[0.08em] text-stone-500">
            Receive into
            <select value={locationId} onChange={(e) => setLocationId(Number(e.target.value))} className={`${input} mt-1 w-full font-normal normal-case tracking-normal text-charcoal`}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        </div>

        {supplierChoice === NEW && (
          <div className="grid gap-2 rounded border border-dashed border-stone-300 bg-cream p-3 sm:grid-cols-[2fr_1fr_1fr]">
            <input autoFocus value={newSup.name} onChange={(e) => setNewSup({ ...newSup, name: e.target.value })} placeholder="Supplier name" className={input} />
            <input value={newSup.phone} onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })} placeholder="Phone" className={input} />
            <label className="flex items-center gap-2 text-sm">
              Pays in
              <input type="number" min={0} value={newSup.termsDays} onChange={(e) => setNewSup({ ...newSup, termsDays: Math.max(0, Number(e.target.value)) })} className={`${input} w-20`} />
              days
            </label>
            <p className="text-xs text-stone-500 sm:col-span-3">
              Saved to <Link href="/admin/suppliers" className="underline">Suppliers</Link> when you receive. Add contact and bank details there.
            </p>
          </div>
        )}
        {supplier && (
          <p className="text-sm text-stone-600">
            {supplier.owed > 0 ? <>{BRAND.shortName} already owes {supplier.name} <b>{kes(supplier.owed)}</b>{supplier.overdue > 0 && <span className="text-brand-700"> ({kes(supplier.overdue)} overdue)</span>}. </> : <>Nothing owed to {supplier.name} right now. </>}
            Terms: {supplier.termsDays ? `${supplier.termsDays} days` : "pay on delivery"}.{" "}
            <Link href={`/admin/suppliers/${supplier.id}`} className="underline">Statement</Link>
          </p>
        )}
      </div>

      <div className="relative rounded-lg border border-line bg-white shadow-card p-4">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matches[0]) add(matches[0]); } }}
          placeholder="Type a product, SKU code or scan a barcode to add a line"
          className={`${input} w-full`}
        />
        {matches.length > 0 && (
          <ul className="absolute left-4 right-4 z-10 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-white shadow-lg">
            {matches.map((k) => (
              <li key={k.id}>
                <button onClick={() => add(k)} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-stone-50">
                  <span>{k.label}</span><span className="font-mono text-xs text-stone-500">{k.code}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-xs uppercase text-stone-500"><th className="py-1">Item</th><th className="w-28">Qty</th><th className="w-36">Unit cost (KES)</th><th className="w-28 text-right">Line</th><th className="w-8" /></tr></thead>
          <tbody className="divide-y">
            {lines.map((l, i) => (
              <tr key={l.skuId}>
                <td className="py-2 pr-2">
                  {byId.get(l.skuId)?.label}
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <input value={l.batchNo ?? ""} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, batchNo: e.target.value } : x)))} placeholder="Batch no. (on the tin)" className={`${input} w-40 px-2 py-1 text-xs`} />
                    <label className="flex items-center gap-1 text-stone-500">
                      Expires
                      <input type="date" value={l.expiresOn ?? ""} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, expiresOn: e.target.value } : x)))} className={`${input} px-2 py-1 text-xs`} />
                    </label>
                  </div>
                </td>
                <td><input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) } : x)))} className={`${input} w-24`} /></td>
                <td><input type="number" min="0" value={l.unitCost ?? ""} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unitCost: e.target.value === "" ? null : Number(e.target.value) } : x)))} className={`${input} w-32`} /></td>
                <td className="text-right">{l.unitCost != null ? kes(l.qty * l.unitCost) : "—"}</td>
                <td className="text-right"><button onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-red-600">×</button></td>
              </tr>
            ))}
            {!lines.length && <tr><td colSpan={5} className="py-6 text-center text-stone-500">No lines yet.</td></tr>}
          </tbody>
        </table>
        {lines.length > 0 && <div className="mt-3 text-right font-semibold">Delivery value {kes(total)}</div>}
        {missingCost > 0 && <p className="mt-1 text-right text-xs text-brand-700">{missingCost} line(s) have no unit cost, so they aren&apos;t counted in what you owe.</p>}
      </div>

      {(supplier || supplierChoice === NEW) && lines.length > 0 && (
        <div className="space-y-3 rounded-lg border border-line bg-white p-4 shadow-card">
          <div className="text-xs font-semibold uppercase tracking-[0.08em] text-stone-500">Payment for this delivery</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSettlement("account")}
              className={`rounded border-2 px-3 py-2 text-left text-sm ${settlement === "account" ? "border-brand-600 bg-brand-50" : "border-line"}`}
            >
              <div className="font-semibold">On account (pay later)</div>
              <div className="text-xs text-stone-500">{kes(total)} added to what you owe · due {terms ? due : "now"}</div>
            </button>
            <button
              type="button"
              onClick={() => setSettlement("paid")}
              className={`rounded border-2 px-3 py-2 text-left text-sm ${settlement === "paid" ? "border-brand-600 bg-brand-50" : "border-line"}`}
            >
              <div className="font-semibold">Paid on delivery</div>
              <div className="text-xs text-stone-500">Recorded as paid in full</div>
            </button>
          </div>
          {settlement === "paid" && (
            <div className="flex flex-wrap gap-2">
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)} className={input}>
                <option value="mpesa">M-Pesa (paybill / till)</option>
                <option value="bank">Bank transfer</option>
                <option value="cash">Cash</option>
                <option value="cheque">Cheque</option>
              </select>
              <input value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="Payment reference (M-Pesa code, cheque no.)" className={`${input} min-w-64 flex-1`} />
            </div>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          disabled={!lines.length || pending || lines.some((l) => !(l.qty > 0)) || (supplierChoice === NEW && newSup.name.trim().length < 2)}
          onClick={() =>
            start(async () => {
              setError(null);
              try {
                await receiveStock(
                  JSON.stringify({
                    locationId,
                    supplierId: supplier?.id ?? null,
                    newSupplier: supplierChoice === NEW ? { name: newSup.name, phone: newSup.phone, termsDays: newSup.termsDays } : null,
                    reference,
                    lines,
                    updateCost: true,
                    settlement,
                    payMethod: settlement === "paid" ? payMethod : undefined,
                    payReference: settlement === "paid" ? payReference : undefined,
                  }),
                );
              } catch (e) {
                if (e instanceof Error && e.message.includes("NEXT_REDIRECT")) throw e;
                setError(e instanceof Error ? e.message : "Failed");
              }
            })
          }
          className={btn}
        >
          {pending ? "Saving…" : `Receive ${lines.length} line(s)`}
        </button>
        <Link href="/admin/stock" className={btnGhost}>Cancel</Link>
      </div>
    </div>
  );
}
