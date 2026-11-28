"use client";

import { useMemo, useState } from "react";
import { kes } from "@/lib/units";
import { creditAvailable, displayPhone, type PosCustomer } from "./types";

const METHOD_LABEL: Record<string, string> = { cash: "Cash", mpesa: "M-Pesa", card: "Card", credit: "On account" };

/**
 * Pick the customer for this sale (or leave it as a walk-in).
 * Search works offline against the till's cached list; adding a new customer needs a connection.
 */
export function CustomerPicker({
  customers,
  selected,
  online,
  onSelect,
  onCreated,
}: {
  customers: PosCustomer[];
  selected: PosCustomer | null;
  online: boolean;
  onSelect: (c: PosCustomer | null) => void;
  onCreated: (c: PosCustomer) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = t.replace(/\D/g, "").replace(/^0/, "");
    const list = !t
      ? customers
      : customers.filter(
          (c) =>
            c.name.toLowerCase().includes(t) ||
            (c.company ?? "").toLowerCase().includes(t) ||
            (digits.length >= 3 && ((c.phone ?? "").includes(digits) || (c.mpesaPhone ?? "").includes(digits))),
        );
    return list.slice(0, 8);
  }, [customers, q]);

  if (selected && !open) {
    const avail = creditAvailable(selected);
    return (
      <div className="flex items-start gap-3 rounded border border-line bg-white p-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 font-serif text-lg text-brand-600">{selected.name.charAt(0).toUpperCase()}</span>
        <div className="min-w-0 flex-1 text-sm">
          <div className="truncate font-semibold">{selected.name}</div>
          <div className="text-xs text-stone-500">
            {displayPhone(selected.phone) || "No phone"}
            {selected.preferredMethod && <> · usually pays {METHOD_LABEL[selected.preferredMethod] ?? selected.preferredMethod}</>}
          </div>
          {(selected.creditAllowed || selected.balance !== 0) && (
            <div className={`mt-1 text-xs font-medium ${selected.balance > 0 ? "text-brand-700" : "text-stone-600"}`}>
              Owes {kes(selected.balance)}
              {selected.creditAllowed && <> · {avail === Infinity ? "no credit limit" : `${kes(avail)} credit left`}</>}
            </div>
          )}
        </div>
        <button onClick={() => { setOpen(true); setQ(""); }} className="text-xs font-semibold uppercase tracking-[0.06em] text-stone-500 hover:text-brand-600">
          Change
        </button>
        <button onClick={() => onSelect(null)} aria-label="Remove customer" className="text-lg leading-none text-stone-400 hover:text-brand-600">
          ×
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-between rounded border border-dashed border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-600 hover:border-brand-600 hover:text-brand-600"
      >
        <span>Walk-in customer</span>
        <span className="text-xs font-semibold uppercase tracking-[0.06em]">+ Add customer</span>
      </button>
    );
  }

  return (
    <div className="rounded border border-line bg-white p-3 shadow-lift">
      {adding ? (
        <NewCustomer
          initial={q}
          online={online}
          onCancel={() => setAdding(false)}
          onCreated={(c) => {
            onCreated(c);
            onSelect(c);
            setAdding(false);
            setOpen(false);
          }}
        />
      ) : (
        <>
          <div className="flex gap-2">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or phone"
              className="min-w-0 flex-1 rounded border border-line px-3 py-2 text-sm outline-none focus:border-brand-600"
            />
            <button onClick={() => setOpen(false)} className="px-2 text-xs font-semibold uppercase tracking-[0.06em] text-stone-500 hover:text-charcoal">
              Close
            </button>
          </div>
          <ul className="mt-2 max-h-56 overflow-y-auto">
            {results.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => {
                    onSelect(c);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left text-sm hover:bg-cream"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="block text-xs text-stone-500">
                      {displayPhone(c.phone)}
                      {c.company && ` · ${c.company}`}
                    </span>
                  </span>
                  {c.balance > 0 && <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">owes {kes(c.balance)}</span>}
                </button>
              </li>
            ))}
            {!results.length && <li className="px-2 py-3 text-sm text-stone-500">No customer matches “{q}”.</li>}
          </ul>
          <button
            onClick={() => setAdding(true)}
            className="mt-2 w-full rounded border-2 border-charcoal py-2 text-xs font-semibold uppercase tracking-[0.06em] hover:bg-charcoal hover:text-white"
          >
            + New customer{q.trim() ? `: ${q.trim()}` : ""}
          </button>
        </>
      )}
    </div>
  );
}

function NewCustomer({
  initial,
  online,
  onCancel,
  onCreated,
}: {
  initial: string;
  online: boolean;
  onCancel: () => void;
  onCreated: (c: PosCustomer) => void;
}) {
  const looksLikePhone = /^[\d\s+]{6,}$/.test(initial.trim());
  const [name, setName] = useState(looksLikePhone ? "" : initial.trim());
  const [phone, setPhone] = useState(looksLikePhone ? initial.trim() : "");
  const [company, setCompany] = useState("");
  const [kraPin, setKraPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/pos/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, company, kraPin }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.issues?.[0] ?? j.error ?? "Could not save");
      onCreated(j.customer);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-stone-500">New customer</div>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className="w-full rounded border border-line px-3 py-2 text-sm outline-none focus:border-brand-600" />
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (also used for M-Pesa)" inputMode="tel" className="w-full rounded border border-line px-3 py-2 text-sm outline-none focus:border-brand-600" />
      <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company / site (optional)" className="w-full rounded border border-line px-3 py-2 text-sm outline-none focus:border-brand-600" />
      <input value={kraPin} onChange={(e) => setKraPin(e.target.value.toUpperCase())} placeholder="KRA PIN for tax invoices (optional)" className="w-full rounded border border-line px-3 py-2 font-mono text-sm outline-none focus:border-brand-600" />
      {!online && <p className="text-xs text-amber-700">You&apos;re offline. New customers can be added once the connection is back.</p>}
      {error && <p className="text-xs text-brand-700">{error}</p>}
      <p className="text-xs text-stone-500">Credit is switched on by a manager in the back office.</p>
      <div className="flex gap-2">
        <button
          disabled={busy || !online || name.trim().length < 2}
          onClick={save}
          className="flex-1 rounded bg-brand-600 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-white hover:bg-brand-700 disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save customer"}
        </button>
        <button onClick={onCancel} className="px-3 text-xs font-semibold uppercase tracking-[0.06em] text-stone-500">
          Back
        </button>
      </div>
    </div>
  );
}
