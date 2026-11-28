"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { recordRepayment } from "../actions";
import { btn, input } from "@/components/ui";
import { kes } from "@/lib/units";

type Method = "cash" | "mpesa_stk" | "mpesa_manual" | "card";

/** Take a payment against a customer's account. M-Pesa can prompt their saved number directly. */
export function RepaymentForm({
  customerId,
  balance,
  mpesaPhone,
  mpesaReady,
}: {
  customerId: number;
  balance: number;
  mpesaPhone: string;
  mpesaReady: boolean;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<Method>(mpesaPhone && mpesaReady ? "mpesa_stk" : "cash");
  const [amount, setAmount] = useState(Math.max(0, balance));
  const [phone, setPhone] = useState(mpesaPhone);
  const [reference, setReference] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "waiting" | "saving" } | { kind: "error" | "done"; msg: string }>({ kind: "idle" });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const save = async (extra: { reference?: string; checkoutRequestId?: string; phone?: string }) => {
    setState({ kind: "saving" });
    const r = await recordRepayment(JSON.stringify({ customerId, amount, method, ...extra }));
    if (r.ok) {
      setState({ kind: "done", msg: `Recorded ${kes(amount)}. Balance now ${kes(r.balance)}.` });
      setReference("");
      router.refresh();
    } else setState({ kind: "error", msg: r.error });
  };

  const prompt = async () => {
    setState({ kind: "waiting" });
    try {
      const res = await fetch("/api/pos/mpesa/stk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, amount, reference: `ACC${customerId}` }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not reach M-Pesa");
      const started = Date.now();
      timer.current = setInterval(async () => {
        const st = await (await fetch(`/api/pos/mpesa/status?checkoutRequestId=${encodeURIComponent(j.checkoutRequestId)}`, { cache: "no-store" })).json().catch(() => null);
        if (st?.status === "confirmed") {
          clearInterval(timer.current!);
          save({ checkoutRequestId: j.checkoutRequestId, phone });
        } else if (st?.status === "failed" || Date.now() - started > 150_000) {
          clearInterval(timer.current!);
          setState({ kind: "error", msg: st?.message ?? "No answer from M-Pesa. If they paid, enter the code instead." });
        }
      }, 2500);
    } catch (e) {
      setState({ kind: "error", msg: e instanceof Error ? e.message : "Failed" });
    }
  };

  const busy = state.kind === "waiting" || state.kind === "saving";
  const tabs: [Method, string][] = [
    ["mpesa_stk", "M-Pesa prompt"],
    ["mpesa_manual", "M-Pesa code"],
    ["cash", "Cash"],
    ["card", "Card"],
  ];

  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-1 rounded border-2 border-line bg-cream p-1">
        {tabs.map(([m, label]) => (
          <button
            key={m}
            type="button"
            disabled={busy || (m === "mpesa_stk" && !mpesaReady)}
            onClick={() => setMethod(m)}
            className={`rounded-sm px-2 py-1.5 text-xs font-semibold uppercase tracking-[0.04em] disabled:opacity-40 ${method === m ? "bg-white text-brand-600 shadow-card" : "text-[#444]"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="block">
        Amount (KES)
        <input type="number" min={1} value={amount} onChange={(e) => setAmount(Math.max(0, Math.round(Number(e.target.value))))} className={`${input} mt-1 w-full text-lg`} />
      </label>
      {method === "mpesa_stk" && (
        <label className="block">
          Send prompt to
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={`${input} mt-1 w-full`} />
          {mpesaPhone && phone === mpesaPhone && <span className="text-xs text-emerald-700">Their saved M-Pesa number</span>}
        </label>
      )}
      {(method === "mpesa_manual" || method === "card") && (
        <input
          value={reference}
          onChange={(e) => setReference(e.target.value.toUpperCase())}
          placeholder={method === "card" ? "Card approval code" : "M-Pesa code, e.g. SKL3ABCD12"}
          className={`${input} w-full font-mono`}
        />
      )}
      {state.kind === "waiting" && <p className="rounded bg-emerald-50 p-2 text-emerald-800">Waiting for them to enter their M-Pesa PIN…</p>}
      {state.kind === "error" && <p className="text-brand-700">{state.msg}</p>}
      {state.kind === "done" && <p className="text-emerald-700">{state.msg}</p>}
      <button
        disabled={busy || amount <= 0 || (method === "mpesa_stk" && !phone.trim()) || (method === "mpesa_manual" && !reference)}
        onClick={() => (method === "mpesa_stk" ? prompt() : save({ reference: reference || undefined }))}
        className={`${btn} w-full`}
      >
        {state.kind === "saving" ? "Saving…" : method === "mpesa_stk" ? `Send M-Pesa prompt for ${kes(amount)}` : `Record ${kes(amount)} payment`}
      </button>
      {!mpesaReady && <p className="text-xs text-stone-500">M-Pesa prompts switch on once the Daraja keys are set up.</p>}
    </div>
  );
}
