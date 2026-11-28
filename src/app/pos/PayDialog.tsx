"use client";

import { useEffect, useRef, useState } from "react";
import { creditAvailable, displayPhone, type Payment, type PosCustomer } from "./types";
import { kes } from "@/lib/units";

type Tab = "cash" | "mpesa" | "card" | "credit";

/** Collect one or more payments (split tender) until the total is covered. */
export function PayDialog({
  total,
  mpesa,
  online,
  reference,
  defaultPhone,
  customer,
  onComplete,
  onClose,
}: {
  total: number;
  mpesa: "off" | "test" | "sandbox" | "production";
  online: boolean;
  reference: string;
  defaultPhone: string;
  customer: PosCustomer | null;
  onComplete: (p: Payment[]) => Promise<void>;
  onClose: () => void;
}) {
  const [payments, setPayments] = useState<Payment[]>([]);
  // open on the customer's usual way of paying
  const [tab, setTab] = useState<Tab>(() => {
    const pref = customer?.preferredMethod;
    if (pref === "credit" && customer?.creditAllowed) return "credit";
    return pref === "mpesa" || pref === "card" ? pref : "cash";
  });
  const tabs: Tab[] = customer?.creditAllowed ? ["cash", "mpesa", "card", "credit"] : ["cash", "mpesa", "card"];
  const [busy, setBusy] = useState(false);
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const due = Math.max(0, total - paid);

  const finish = async (all: Payment[]) => {
    setBusy(true);
    try {
      await onComplete(all);
    } finally {
      setBusy(false);
    }
  };

  const addPayment = (p: Payment) => {
    const all = [...payments, p];
    setPayments(all);
    if (all.reduce((a, x) => a + x.amount, 0) >= total) finish(all);
  };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <div className="eyebrow">Amount due</div>
            <div className="mt-1 font-serif text-4xl">{kes(due)}</div>
          </div>
          <button disabled={busy || payments.some((p) => p.method === "mpesa_stk")} onClick={onClose} className="text-sm text-stone-500 hover:text-stone-800 disabled:opacity-30">
            Back to sale
          </button>
        </div>

        {payments.length > 0 && (
          <ul className="border-b border-line bg-cream px-5 py-2 text-sm">
            {payments.map((p, i) => (
              <li key={i} className="flex justify-between">
                <span>{label(p)}</span>
                <span>{kes(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}

        {busy ? (
          <div className="p-10 text-center text-stone-600">Saving sale…</div>
        ) : (
          <>
            <div className="flex border-b">
              {tabs.map((t) => (
                <button key={t} onClick={() => setTab(t)} className={`flex-1 py-3 font-medium ${tab === t ? "border-b-2 border-brand-600 text-brand-600" : "text-stone-500"}`}>
                  {t === "cash" ? "Cash" : t === "mpesa" ? "M-Pesa" : t === "card" ? "Card" : "On account"}
                  {customer?.preferredMethod && (t === customer.preferredMethod) && <span className="ml-1 align-middle text-[0.6rem] font-bold uppercase tracking-[0.1em] text-stone-400">usual</span>}
                </button>
              ))}
            </div>
            <div className="p-5">
              {tab === "cash" && <CashTab due={due} onPay={addPayment} />}
              {tab === "mpesa" && (
                <MpesaTab
                  due={due}
                  mpesa={mpesa}
                  online={online}
                  reference={reference}
                  defaultPhone={displayPhone(customer?.mpesaPhone ?? customer?.phone) || defaultPhone}
                  savedFor={customer?.mpesaPhone ? customer.name : null}
                  onPay={addPayment}
                />
              )}
              {tab === "card" && <CardTab due={due} onPay={addPayment} />}
              {tab === "credit" && customer && <CreditTab due={due} customer={customer} online={online} onPay={addPayment} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function label(p: Payment) {
  if (p.method === "cash") return `Cash${p.tendered && p.tendered > p.amount ? ` (given ${kes(p.tendered)}, change ${kes(p.tendered - p.amount)})` : ""}`;
  if (p.method === "card") return `Card ${p.reference ?? ""}`;
  if (p.method === "credit") return "On account";
  return `M-Pesa ${p.reference ?? ""}`;
}

function CashTab({ due, onPay }: { due: number; onPay: (p: Payment) => void }) {
  const [given, setGiven] = useState<number | "">("");
  const g = given === "" ? 0 : given;
  const quick = [...new Set([due, Math.ceil(due / 100) * 100, Math.ceil(due / 500) * 500, Math.ceil(due / 1000) * 1000])].filter((x) => x >= due).slice(0, 4);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-2">
        {quick.map((q) => (
          <button key={q} onClick={() => setGiven(q)} className="rounded border border-line bg-cream py-2 text-sm font-semibold hover:border-brand-600 hover:text-brand-600">
            {q.toLocaleString()}
          </button>
        ))}
      </div>
      <input autoFocus type="number" inputMode="numeric" value={given} onChange={(e) => setGiven(e.target.value === "" ? "" : Number(e.target.value))} placeholder="Cash received" className="w-full rounded-lg border-2 px-4 py-3 text-2xl" />
      <div className="flex justify-between text-lg">
        <span>Change</span>
        <span className="font-bold">{g >= due ? kes(g - due) : "—"}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button disabled={g <= 0 || g >= due} onClick={() => onPay({ method: "cash", amount: g, tendered: g })} className="rounded border-2 border-charcoal py-3 text-sm font-semibold uppercase tracking-[0.08em] text-charcoal hover:bg-charcoal hover:text-white disabled:opacity-30">
          Part pay {g > 0 && g < due ? kes(g) : ""}
        </button>
        <button disabled={g < due} onClick={() => onPay({ method: "cash", amount: due, tendered: g })} className="rounded bg-brand-600 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700 disabled:opacity-30">
          Complete sale
        </button>
      </div>
    </div>
  );
}

function CardTab({ due, onPay }: { due: number; onPay: (p: Payment) => void }) {
  const [amount, setAmount] = useState(due);
  const [ref, setRef] = useState("");
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">Run the card on the card machine, then enter the approval code from its slip.</p>
      <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full rounded-lg border-2 px-4 py-2 text-xl" />
      <input autoFocus value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Approval / auth code" className="w-full rounded-lg border-2 px-4 py-2" />
      <button disabled={!ref.trim() || amount <= 0 || amount > due} onClick={() => onPay({ method: "card", amount, reference: ref.trim() })} className="w-full rounded bg-brand-600 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700 disabled:opacity-30">
        Card approved: record {kes(amount)}
      </button>
    </div>
  );
}

function MpesaTab({
  due,
  mpesa,
  online,
  reference,
  defaultPhone,
  savedFor,
  onPay,
}: {
  due: number;
  mpesa: string;
  online: boolean;
  reference: string;
  defaultPhone: string;
  savedFor: string | null;
  onPay: (p: Payment) => void;
}) {
  const stkAvailable = mpesa !== "off" && online;
  const [mode, setMode] = useState<"stk" | "manual">(stkAvailable ? "stk" : "manual");
  const [phone, setPhone] = useState(defaultPhone);
  const [amount, setAmount] = useState(due);
  const [code, setCode] = useState("");
  const [state, setState] = useState<{ kind: "idle" } | { kind: "waiting"; id: string } | { kind: "error"; msg: string }>({ kind: "idle" });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const send = async () => {
    setState({ kind: "waiting", id: "" });
    try {
      const res = await fetch("/api/pos/mpesa/stk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone, amount, reference }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not reach M-Pesa");
      const id: string = j.checkoutRequestId;
      setState({ kind: "waiting", id });
      const started = Date.now();
      timer.current = setInterval(async () => {
        try {
          const r = await fetch(`/api/pos/mpesa/status?checkoutRequestId=${encodeURIComponent(id)}`, { cache: "no-store" });
          const s = await r.json();
          if (s.status === "confirmed") {
            clearInterval(timer.current!);
            onPay({ method: "mpesa_stk", amount, phone, reference: s.receipt, checkoutRequestId: id });
          } else if (s.status === "failed") {
            clearInterval(timer.current!);
            setState({ kind: "error", msg: s.message ?? "Payment failed or was cancelled" });
          } else if (Date.now() - started > 150_000) {
            clearInterval(timer.current!);
            setState({ kind: "error", msg: "No answer from M-Pesa. If the customer has an SMS, use “Paid to till” with the code." });
          }
        } catch {
          /* keep polling */
        }
      }, 2500);
    } catch (e) {
      setState({ kind: "error", msg: e instanceof Error ? e.message : "Failed" });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2 text-sm">
        <button disabled={!stkAvailable} onClick={() => setMode("stk")} className={`flex-1 rounded-lg border-2 py-2 ${mode === "stk" ? "border-brand-600 bg-brand-50" : "border-stone-200"} disabled:opacity-40`}>
          Send prompt to phone
        </button>
        <button onClick={() => setMode("manual")} className={`flex-1 rounded-lg border-2 py-2 ${mode === "manual" ? "border-brand-600 bg-brand-50" : "border-stone-200"}`}>
          Paid to till (enter code)
        </button>
      </div>
      {!stkAvailable && <p className="text-xs text-stone-500">{online ? "STK push is not set up yet." : "Offline: phone prompts need a connection."} Ask the customer to pay the till number and enter the M-Pesa code from their SMS.</p>}

      <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full rounded-lg border-2 px-4 py-2 text-xl" />

      {mode === "stk" ? (
        <>
          <input autoFocus={!phone} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Customer phone, e.g. 0712 345 678" className="w-full rounded-lg border-2 px-4 py-2" />
          {savedFor && phone && <p className="-mt-1 text-xs text-emerald-700">Saved M-Pesa number for {savedFor}. Just send the prompt.</p>}
          {state.kind === "waiting" ? (
            <div className="rounded-lg bg-emerald-50 p-4 text-center text-emerald-800">
              <div className="font-semibold">Waiting for the customer to enter their M-Pesa PIN…</div>
              <div className="text-xs">This completes by itself when payment is confirmed.</div>
            </div>
          ) : (
            <button disabled={!phone.trim() || amount <= 0 || amount > due} onClick={send} className="w-full rounded bg-emerald-600 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-emerald-700 disabled:opacity-30">
              Send M-Pesa request for {kes(amount)}
            </button>
          )}
          {state.kind === "error" && <p className="text-sm text-red-600">{state.msg}</p>}
          {mpesa === "test" && <p className="text-xs text-fuchsia-700">Test mode: approves after 4 seconds. Amount 1 simulates a cancelled prompt.</p>}
        </>
      ) : (
        <>
          <input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="M-Pesa code, e.g. SKL3ABCD12" className="w-full rounded-lg border-2 px-4 py-2 font-mono tracking-wider" />
          <p className="text-xs text-stone-500">Check the amount on the customer&apos;s SMS. Codes are matched against Safaricom&apos;s till notifications for reconciliation.</p>
          <button disabled={!/^[A-Z0-9]{8,12}$/.test(code) || amount <= 0 || amount > due} onClick={() => onPay({ method: "mpesa_manual", amount, reference: code })} className="w-full rounded bg-emerald-600 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-emerald-700 disabled:opacity-30">
            Record M-Pesa {kes(amount)}
          </button>
        </>
      )}
    </div>
  );
}

function CreditTab({ due, customer, online, onPay }: { due: number; customer: PosCustomer; online: boolean; onPay: (p: Payment) => void }) {
  const avail = creditAvailable(customer);
  const max = Math.min(due, avail);
  const [amount, setAmount] = useState(max === Infinity ? due : max);
  const after = customer.balance + amount;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded border border-line bg-cream p-2">
          <div className="text-[0.62rem] font-bold uppercase tracking-[0.12em] text-stone-500">Owes now</div>
          <div className="font-semibold">{kes(customer.balance)}</div>
        </div>
        <div className="rounded border border-line bg-cream p-2">
          <div className="text-[0.62rem] font-bold uppercase tracking-[0.12em] text-stone-500">Limit</div>
          <div className="font-semibold">{customer.creditLimit > 0 ? kes(customer.creditLimit) : "None"}</div>
        </div>
        <div className="rounded border border-line bg-cream p-2">
          <div className="text-[0.62rem] font-bold uppercase tracking-[0.12em] text-stone-500">Available</div>
          <div className={`font-semibold ${avail < due ? "text-brand-700" : ""}`}>{avail === Infinity ? "No limit" : kes(avail)}</div>
        </div>
      </div>
      <input type="number" value={amount} onChange={(e) => setAmount(Math.max(0, Math.round(Number(e.target.value))))} className="w-full rounded-lg border-2 px-4 py-2 text-xl" />
      {avail < due && <p className="text-xs text-brand-700">Only {kes(avail)} of credit is left. Take the rest in cash, M-Pesa or card.</p>}
      {!online && <p className="text-xs text-amber-700">Offline: the balance shown is from when the till last synced.</p>}
      <p className="text-sm text-stone-600">
        {customer.name} will owe <b>{kes(after)}</b> after this sale.
      </p>
      <button
        disabled={amount <= 0 || amount > due || amount > avail}
        onClick={() => onPay({ method: "credit", amount })}
        className="w-full rounded bg-charcoal py-3 text-sm font-semibold uppercase tracking-[0.08em] text-white hover:bg-black disabled:opacity-30"
      >
        Put {kes(amount)} on account
      </button>
    </div>
  );
}
