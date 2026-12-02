"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { kv, queue, type QueuedSale } from "./store";
import type { Bootstrap, CartLine, CompletedSale, Payment, PosCustomer } from "./types";
import { CustomerPicker } from "./CustomerPicker";
import { lineTotal } from "./types";
import { LoginScreen } from "./LoginScreen";
import { ProductPicker } from "./ProductPicker";
import { ConfigureDialog } from "./ConfigureDialog";
import { PayDialog } from "./PayDialog";
import { Receipt } from "./Receipt";
import { kes } from "@/lib/units";
import { Logo } from "@/components/Logo";
import { LicenceBanner } from "@/components/LicenceBanner";
import { soldAfterLock } from "@/lib/licence";
import type { DealRule, PriceTier } from "@/lib/pricing";
import { pricedCart, skuIndex } from "./pricing";
import { BRAND, chartLabel } from "@brand/brand";

type AuthState = "loading" | "login" | "ready";

export function PosApp() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [stale, setStale] = useState(false);
  const [pending, setPending] = useState<QueuedSale[]>([]);
  const [cart, setCart] = useState<CartLine[]>(() => {
    // restore an unfinished sale (e.g. after a refresh)
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem(`${BRAND.storageKey}-cart`) ?? "[]");
    } catch {
      return [];
    }
  });
  const [customer, setCustomer] = useState<PosCustomer | null>(null);
  const [discount, setDiscount] = useState(0);
  const [configuring, setConfiguring] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<CompletedSale | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const syncing = useRef(false);
  /** latest deals and bulk prices, refreshed every minute (falls back to the bootstrap copy) */
  const [pricing, setPricing] = useState<{ deals: DealRule[]; tiers: Record<number, PriceTier[]> } | null>(null);
  /** ticks so deals start and stop on time while the till sits open */
  const [now, setNow] = useState(() => new Date());

  /* ---------------- bootstrap & auth ---------------- */

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/pos/bootstrap", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuth("login");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Bootstrap;
      await kv.set("bootstrap", data);
      setBoot(data);
      setStale(false);
      setAuth("ready");
    } catch {
      // offline: fall back to the copy on this device
      const cached = await kv.get<Bootstrap>("bootstrap");
      if (cached) {
        setBoot(cached);
        setStale(true);
        setAuth("ready");
      } else setAuth("login");
    }
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const boot = setTimeout(loadBootstrap, 0);
    queue.all().then(setPending);
    return () => {
      clearTimeout(boot);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [loadBootstrap]);

  useEffect(() => {
    try {
      localStorage.setItem(`${BRAND.storageKey}-cart`, JSON.stringify(cart));
    } catch {}
  }, [cart]);

  /* ---------------- offline queue sync ---------------- */

  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      const items = (await queue.all()).filter((q) => !q.permanent);
      if (!items.length) return;
      const res = await fetch("/api/pos/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sales: items.map((i) => i.payload) }),
      });
      if (res.status === 401) {
        setAuth("login");
        return;
      }
      if (!res.ok) return;
      const { results } = (await res.json()) as { results: { id: string; ok: boolean; permanent?: boolean; error?: string }[] };
      for (const r of results) {
        const item = items.find((i) => i.id === r.id);
        if (!item) continue;
        if (r.ok) await queue.remove(r.id);
        else await queue.put({ ...item, lastError: r.error, permanent: r.permanent });
      }
      setOnline(true);
    } catch {
      setOnline(false);
    } finally {
      setPending(await queue.all());
      syncing.current = false;
    }
  }, []);

  useEffect(() => {
    if (auth !== "ready") return;
    const first = setTimeout(sync, 0);
    const t = setInterval(sync, 15000);
    window.addEventListener("online", sync);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      window.removeEventListener("online", sync);
    };
  }, [auth, sync]);

  useEffect(() => {
    if (auth !== "ready") return;
    const refresh = async () => {
      setNow(new Date());
      try {
        const res = await fetch("/api/pos/pricing", { cache: "no-store" });
        if (!res.ok) return;
        const j = await res.json();
        const next = { deals: j.deals as DealRule[], tiers: j.tiers as Record<number, PriceTier[]> };
        setPricing(next);
        kv.set("pricing", next).catch(() => {});
      } catch {
        const cached = await kv.get<{ deals: DealRule[]; tiers: Record<number, PriceTier[]> }>("pricing");
        if (cached) setPricing((p) => p ?? cached);
      }
    };
    const first = setTimeout(refresh, 0);
    const t = setInterval(refresh, 60000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [auth]);

  /* ---------------- cart ---------------- */

  const index = useMemo(() => skuIndex(boot?.products ?? []), [boot]);
  const deals = useMemo(() => pricing?.deals ?? boot?.deals ?? [], [pricing, boot]);
  const priced = useMemo(() => pricedCart(cart, index, deals, pricing?.tiers ?? null, now), [cart, index, deals, pricing, now]);
  const liveDeals = deals.filter((d) => d.inStore && d.active && new Date(d.startsAt) <= now && now < new Date(d.endsAt));
  const subtotal = priced.reduce((a, l) => a + lineTotal(l), 0);
  const total = Math.max(0, subtotal - discount);

  const addLine = (line: CartLine) => {
    setCart((c) => {
      const same = c.find((x) => x.key === line.key);
      if (same) return c.map((x) => (x.key === line.key ? { ...x, qty: x.qty + line.qty } : x));
      return [...c, line];
    });
    setConfiguring(null);
  };

  /** Keep the till's cached customer list current (also used offline). */
  const saveCustomer = useCallback((c: PosCustomer) => {
    setBoot((b) => {
      if (!b) return b;
      const customers = [c, ...b.customers.filter((x) => x.id !== c.id)];
      const next = { ...b, customers };
      kv.set("bootstrap", next).catch(() => {});
      return next;
    });
  }, []);

  const product = useMemo(() => boot?.products.find((p) => p.id === configuring) ?? null, [boot, configuring]);

  const nextReceiptNumber = useCallback(() => {
    if (!boot) return "";
    const key = `${BRAND.storageKey}-counter-${boot.terminal.code}`;
    const local = Number(localStorage.getItem(key) ?? 0);
    const n = Math.max(local, boot.lastNumber) + 1;
    localStorage.setItem(key, String(n));
    return `${boot.terminal.code}-${String(n).padStart(6, "0")}`;
  }, [boot]);

  const completeSale = async (payments: Payment[]) => {
    if (!boot) return;
    const id = crypto.randomUUID();
    const number = nextReceiptNumber();
    const soldAt = new Date().toISOString();
    const payload = {
      id,
      number,
      terminalCode: boot.terminal.code,
      soldAt,
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? null,
      customerPhone: customer?.phone ?? null,
      discount,
      lines: priced.map((l) => ({
        skuId: l.skuId,
        description: l.description,
        qty: l.qty,
        unitPrice: l.unitPrice,
        listPrice: l.listPrice ?? l.unitPrice,
        priceRule: l.priceRule ?? null,
        priceNote: l.priceNote ?? null,
        dealId: l.dealId ?? null,
        tintFee: l.tintFee,
        discount: l.discount,
        colour: l.colour ?? null,
        baseName: l.baseName ?? null,
        formula: l.formula ?? undefined,
      })),
      payments,
    };

    // Queue first so nothing is lost if the network drops mid-request
    await queue.put({ id, number, payload, queuedAt: soldAt });
    let synced = false;
    let finalNumber = number;
    let serverBalance: number | null = null;
    let etims: { status: string; data?: CompletedSale["etims"] } = { status: (boot.business ?? FALLBACK_BUSINESS).etimsMode === "off" ? "off" : "pending" };
    try {
      const res = await fetch("/api/pos/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        await queue.remove(id);
        synced = true;
        finalNumber = j.number ?? number;
        serverBalance = typeof j.customerBalance === "number" ? j.customerBalance : null;
        if (j.etims) etims = j.etims;
        if (j.stockWarning) setToast("Sold more than the system shows in stock. Check the count.");
      } else if (res.status === 402) {
        // subscription lapsed: nothing was recorded, so take it off the till and lock the pay button
        await queue.remove(id);
        if (j.licence) setBoot({ ...boot, licence: j.licence });
        setToast(j.error ?? "Subscription lapsed");
        setPending(await queue.all());
        return;
      } else if (res.status === 422 || res.status === 400) {
        // the server refused this sale (e.g. M-Pesa not confirmed); don't keep retrying it
        await queue.remove(id);
        setPaying(true);
        setToast(j.error ?? "Sale was rejected");
        setPending(await queue.all());
        return;
      }
    } catch {
      setOnline(false);
    }
    setPending(await queue.all());

    // remember how this customer paid and what they now owe
    let balanceAfter: number | null = null;
    if (customer) {
      const credit = payments.filter((p) => p.method === "credit").reduce((a, p) => a + p.amount, 0);
      const main = [...payments].sort((a, b) => b.amount - a.amount)[0];
      const stk = payments.find((p) => p.method === "mpesa_stk")?.phone;
      balanceAfter = serverBalance ?? customer.balance + credit;
      saveCustomer({
        ...customer,
        balance: balanceAfter,
        preferredMethod: main.method.startsWith("mpesa") ? "mpesa" : main.method,
        mpesaPhone: stk ? toMsisdn(stk) ?? customer.mpesaPhone : customer.mpesaPhone,
      });
    }

    setReceipt({
      id,
      number: finalNumber,
      soldAt,
      lines: priced,
      payments,
      subtotal,
      discount,
      total,
      customerName: customer?.name,
      customerPhone: customer?.phone ?? undefined,
      customerBalance: balanceAfter,
      customerKraPin: customer?.kraPin ?? null,
      etimsStatus: etims.status,
      etims: etims.data ?? null,
      cashier: boot.user.name,
      synced,
    });
    setCart([]);
    setDiscount(0);
    setCustomer(null);
    setPaying(false);
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setAuth("login");
  };

  /* ---------------- render ---------------- */

  if (auth === "loading") return <div className="grid h-screen place-items-center text-stone-500">Loading till…</div>;
  if (auth === "login" || !boot) return <LoginScreen onLoggedIn={loadBootstrap} />;

  const failed = pending.filter((p) => p.permanent);
  const locked = soldAfterLock(boot.licence, now);

  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-white px-6 py-3">
        <Logo className="h-10" />
        <div className="leading-tight">
          <div className="eyebrow">Point of sale</div>
          <div className="text-sm text-stone-600">
            {boot.terminal.name} · {boot.location.name}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2.5 text-sm">
          <span className="flex items-center gap-2 rounded-full border border-line px-3 py-1">
            <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-500" : "bg-gold"}`} />
            {online ? "Online" : "Offline: sales saved on this till"}
          </span>
          {pending.length > 0 && (
            <button onClick={sync} className="rounded-full bg-gold px-3 py-1 text-xs font-semibold text-charcoal">
              {pending.length} to sync
            </button>
          )}
          {stale && <span className="rounded-full bg-cream px-3 py-1 text-xs">prices from {new Date(boot.generatedAt).toLocaleString()}</span>}
          {boot.demo && <span className="rounded-full bg-gold px-3 py-1 text-xs font-semibold text-charcoal">Demo data</span>}
          {boot.mpesa === "test" && <span className="rounded-full bg-fuchsia-600 px-3 py-1 text-xs font-semibold text-white">M-Pesa test mode</span>}
          <span className="border-l border-line pl-3 font-medium">{boot.user.name}</span>
          {boot.user.role !== "cashier" && (
            <a href="/admin" className="rounded border-2 border-charcoal px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] hover:bg-charcoal hover:text-white">
              Back office
            </a>
          )}
          <button onClick={logout} className="rounded border-2 border-brand-600 bg-brand-600 px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] text-white hover:bg-brand-700">
            Lock
          </button>
        </div>
      </header>
      <LicenceBanner licence={locked ? { ...boot.licence!, status: "locked" } : boot.licence} />

      {failed.length > 0 && (
        <div className="bg-red-100 px-4 py-2 text-sm text-red-800">
          {failed.length} offline sale(s) were refused by the server: {failed.map((f) => `${f.number}: ${f.lastError}`).join("; ")}. Tell a manager.
        </div>
      )}
      {liveDeals.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-brand-600 px-6 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-white">
          {liveDeals.map((d) => (
            <span key={d.id}>
              {d.badge || d.name} · on till until {new Date(d.endsAt).toLocaleString("en-KE", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" })}
            </span>
          ))}
        </div>
      )}
      {toast && (
        <div className="flex items-center bg-amber-100 px-4 py-2 text-sm text-amber-900">
          {toast}
          <button className="ml-auto underline" onClick={() => setToast(null)}>
            dismiss
          </button>
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <ProductPicker products={boot.products} popular={boot.popular?.products ?? []} onPick={(id) => setConfiguring(id)} onQuickAdd={addLine} />

        <aside className="flex min-h-0 flex-col border-l border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h2 className="font-serif text-2xl leading-none">Current sale</h2>
              {cart.length > 0 && <div className="mt-1 text-xs text-stone-500">{cart.length} item{cart.length === 1 ? "" : "s"}</div>}
            </div>
            {cart.length > 0 && (
              <button className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-600 hover:underline" onClick={() => confirm("Clear this sale?") && setCart([])}>
                Clear
              </button>
            )}
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {cart.length === 0 && (
              <li className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-stone-500">
                <span className="flex gap-1">
                  <span className="h-3 w-6 rounded-sm bg-brand-600" />
                  <span className="h-3 w-6 rounded-sm bg-gold" />
                  <span className="h-3 w-6 rounded-sm bg-mblue" />
                </span>
                Pick a product or scan a barcode to start a sale
              </li>
            )}
            {priced.map((l) => (
              <li key={l.key} className="flex gap-3 px-5 py-4">
                {l.colour ? (
                  <span className="mt-0.5 h-10 w-10 shrink-0 rounded-md border border-line" style={{ background: l.colour.hex }} />
                ) : (
                  <span className="mt-0.5 h-10 w-10 shrink-0 rounded-md bg-cream" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium leading-snug">{l.description}</div>
                  {l.colour && (
                    <div className="mt-0.5 text-xs text-stone-600">
                      <span className="font-semibold text-charcoal">{l.colour.name}</span>
                      {l.colour.chart && <span className="text-stone-500"> · {chartLabel(l.colour.chart)} {l.colour.code}</span>}
                      {l.baseConfirmed === false && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800">confirm base</span>}
                    </div>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <button className="h-9 w-9 rounded border border-line bg-white text-lg hover:border-charcoal" onClick={() => setCart((c) => c.flatMap((x) => (x.key === l.key ? (x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : []) : [x])))}>
                      −
                    </button>
                    <input
                      type="number"
                      step={l.allowFraction ? "0.5" : "1"}
                      className="h-9 w-14 rounded border border-line text-center text-sm"
                      value={l.qty}
                      onChange={(e) => {
                        const q = Number(e.target.value);
                        if (q > 0) setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: l.allowFraction ? q : Math.round(q) } : x)));
                      }}
                    />
                    <button className="h-9 w-9 rounded border border-line bg-white text-lg hover:border-charcoal" onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: x.qty + 1 } : x)))}>
                      +
                    </button>
                    <span className="text-xs text-stone-500">
                      × {kes(l.unitPrice + l.tintFee)}
                      {l.priceRule && l.listPrice != null && <s className="ml-1 text-stone-400">{kes(l.listPrice + l.tintFee)}</s>}
                    </span>
                  </div>
                  {l.priceNote && (
                    <div className={`mt-1.5 inline-block rounded px-1.5 py-0.5 text-[0.68rem] font-semibold uppercase tracking-[0.05em] ${l.priceRule === "deal" ? "bg-brand-600 text-white" : "bg-mblue/10 text-mblue"}`}>
                      {l.priceNote}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold whitespace-nowrap">{kes(lineTotal(l))}</div>
                  <button className="mt-1 text-xs text-stone-400 hover:text-brand-600" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}>
                    remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="space-y-3 border-t border-line bg-cream/60 px-5 py-5">
            <CustomerPicker customers={boot.customers ?? []} selected={customer} online={online} onSelect={setCustomer} onCreated={saveCustomer} />
            <div className="flex items-center justify-between text-sm">
              <span>Subtotal</span>
              <span>{kes(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span>Discount</span>
              <input
                type="number"
                min={0}
                className="w-28 rounded border px-2 py-1 text-right"
                value={discount || ""}
                placeholder="0"
                onChange={(e) => setDiscount(Math.max(0, Math.min(subtotal, Math.round(Number(e.target.value) || 0))))}
              />
            </div>
            <div className="flex items-baseline justify-between border-t border-line pt-2">
              <span className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-stone-500">Total</span>
              <span className="font-serif text-3xl">{kes(total)}</span>
            </div>
            <button
              disabled={!cart.length || locked}
              onClick={() => setPaying(true)}
              className="w-full rounded bg-brand-600 py-4 text-sm font-semibold uppercase tracking-[0.08em] text-white shadow-lift transition hover:-translate-y-0.5 hover:bg-brand-700 disabled:translate-y-0 disabled:opacity-40 disabled:shadow-none"
            >
              {locked ? "Subscription lapsed" : "Take payment"}
            </button>
          </div>
        </aside>
      </main>

      {product && <ConfigureDialog product={product} colours={boot.colours} popularColours={boot.popular?.colours ?? []} rules={boot.rules} onAdd={addLine} onClose={() => setConfiguring(null)} />}
      {paying && <PayDialog total={total} mpesa={boot.mpesa} online={online} reference={boot.terminal.code} defaultPhone="" customer={customer} onComplete={completeSale} onClose={() => setPaying(false)} />}
      {receipt && <Receipt sale={receipt} business={boot.business ?? FALLBACK_BUSINESS} products={boot.products} onClose={() => setReceipt(null)} />}
    </div>
  );
}

/** 07xx / 01xx / +2547xx → 2547xxxxxxxx */
function toMsisdn(raw: string): string | null {
  const m = raw.replace(/\D/g, "").match(/^(?:254|0)?([17]\d{8})$/);
  return m ? `254${m[1]}` : null;
}

/** Used if this till's cached data is from before receipts carried the business header. */
const FALLBACK_BUSINESS = {
  name: BRAND.receipt.name,
  address: BRAND.receipt.address,
  phone: BRAND.receipt.phone,
  pin: "",
  vatRegistered: true,
  etimsMode: "off" as const,
};
