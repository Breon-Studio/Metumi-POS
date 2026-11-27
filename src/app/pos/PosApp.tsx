"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { kv, queue, type QueuedSale } from "./store";
import type { Bootstrap, CartLine, CompletedSale, Payment } from "./types";
import { lineTotal } from "./types";
import { LoginScreen } from "./LoginScreen";
import { ProductPicker } from "./ProductPicker";
import { ConfigureDialog } from "./ConfigureDialog";
import { PayDialog } from "./PayDialog";
import { Receipt } from "./Receipt";
import { kes } from "@/lib/units";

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
      return JSON.parse(localStorage.getItem("metumi-cart") ?? "[]");
    } catch {
      return [];
    }
  });
  const [customer, setCustomer] = useState({ name: "", phone: "" });
  const [discount, setDiscount] = useState(0);
  const [configuring, setConfiguring] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<CompletedSale | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const syncing = useRef(false);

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
      localStorage.setItem("metumi-cart", JSON.stringify(cart));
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

  /* ---------------- cart ---------------- */

  const subtotal = cart.reduce((a, l) => a + lineTotal(l), 0);
  const total = Math.max(0, subtotal - discount);

  const addLine = (line: CartLine) => {
    setCart((c) => {
      const same = c.find((x) => x.key === line.key);
      if (same) return c.map((x) => (x.key === line.key ? { ...x, qty: x.qty + line.qty } : x));
      return [...c, line];
    });
    setConfiguring(null);
  };

  const product = useMemo(() => boot?.products.find((p) => p.id === configuring) ?? null, [boot, configuring]);

  const nextReceiptNumber = useCallback(() => {
    if (!boot) return "";
    const key = `metumi-counter-${boot.terminal.code}`;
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
      customerName: customer.name || null,
      customerPhone: customer.phone || null,
      discount,
      lines: cart.map((l) => ({
        skuId: l.skuId,
        description: l.description,
        qty: l.qty,
        unitPrice: l.unitPrice,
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
    try {
      const res = await fetch("/api/pos/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        await queue.remove(id);
        synced = true;
        finalNumber = j.number ?? number;
        if (j.stockWarning) setToast("Sold more than the system shows in stock. Check the count.");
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

    setReceipt({
      id,
      number: finalNumber,
      soldAt,
      lines: cart,
      payments,
      subtotal,
      discount,
      total,
      customerName: customer.name,
      customerPhone: customer.phone,
      cashier: boot.user.name,
      synced,
    });
    setCart([]);
    setDiscount(0);
    setCustomer({ name: "", phone: "" });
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

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-3 bg-brand-700 px-4 py-2 text-white">
        <span className="font-semibold">Metumi POS</span>
        <span className="text-sm text-brand-100">
          {boot.terminal.name} · {boot.location.name}
        </span>
        <span className="ml-auto flex items-center gap-2 text-sm">
          <span className={`h-2.5 w-2.5 rounded-full ${online ? "bg-emerald-400" : "bg-amber-400"}`} />
          {online ? "Online" : "Offline: sales are saved on this till"}
        </span>
        {pending.length > 0 && (
          <button onClick={sync} className="rounded bg-amber-500 px-2 py-1 text-xs font-semibold text-stone-900">
            {pending.length} to sync
          </button>
        )}
        {stale && <span className="rounded bg-white/15 px-2 py-1 text-xs">prices from {new Date(boot.generatedAt).toLocaleString()}</span>}
        {boot.mpesa === "test" && <span className="rounded bg-fuchsia-500 px-2 py-1 text-xs font-semibold">M-PESA TEST MODE</span>}
        <span className="text-sm">{boot.user.name}</span>
        {boot.user.role !== "cashier" && (
          <a href="/admin" className="rounded bg-white/15 px-2 py-1 text-sm hover:bg-white/25">
            Back office
          </a>
        )}
        <button onClick={logout} className="rounded bg-white/15 px-2 py-1 text-sm hover:bg-white/25">
          Lock
        </button>
      </header>

      {failed.length > 0 && (
        <div className="bg-red-100 px-4 py-2 text-sm text-red-800">
          {failed.length} offline sale(s) were refused by the server: {failed.map((f) => `${f.number}: ${f.lastError}`).join("; ")}. Tell a manager.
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

      <main className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1fr_400px]">
        <ProductPicker products={boot.products} onPick={(id) => setConfiguring(id)} onQuickAdd={addLine} />

        <aside className="flex min-h-0 flex-col border-l border-stone-200 bg-white">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="font-semibold">Current sale</h2>
            {cart.length > 0 && (
              <button className="text-sm text-red-600" onClick={() => confirm("Clear this sale?") && setCart([])}>
                Clear
              </button>
            )}
          </div>
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
            {cart.length === 0 && <li className="p-6 text-center text-sm text-stone-500">Search or scan to add items</li>}
            {cart.map((l) => (
              <li key={l.key} className="flex gap-3 px-4 py-3">
                {l.colour ? (
                  <span className="mt-1 h-8 w-8 shrink-0 rounded border border-stone-300" style={{ background: l.colour.hex }} />
                ) : (
                  <span className="mt-1 h-8 w-8 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{l.description}</div>
                  {l.colour && (
                    <div className="text-xs text-stone-600">
                      {l.colour.chart === "crown" ? "Crown" : l.colour.chart === "duracoat" ? "DuraCoat" : ""} {l.colour.code} {l.colour.name}
                      {l.baseName && <> · {l.baseName} base</>}
                      {l.baseConfirmed === false && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800">confirm base</span>}
                    </div>
                  )}
                  <div className="mt-1 flex items-center gap-2">
                    <button className="h-7 w-7 rounded border" onClick={() => setCart((c) => c.flatMap((x) => (x.key === l.key ? (x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : []) : [x])))}>
                      −
                    </button>
                    <input
                      type="number"
                      step={l.allowFraction ? "0.5" : "1"}
                      className="h-7 w-16 rounded border text-center text-sm"
                      value={l.qty}
                      onChange={(e) => {
                        const q = Number(e.target.value);
                        if (q > 0) setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: l.allowFraction ? q : Math.round(q) } : x)));
                      }}
                    />
                    <button className="h-7 w-7 rounded border" onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: x.qty + 1 } : x)))}>
                      +
                    </button>
                    <span className="text-xs text-stone-500">× {kes(l.unitPrice + l.tintFee)}</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold">{kes(lineTotal(l))}</div>
                  <button className="text-xs text-red-600" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}>
                    remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="space-y-2 border-t px-4 py-3">
            <div className="grid grid-cols-2 gap-2">
              <input className="rounded border px-2 py-1.5 text-sm" placeholder="Customer name (optional)" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
              <input className="rounded border px-2 py-1.5 text-sm" placeholder="Phone (optional)" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
            </div>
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
            <div className="flex items-center justify-between text-xl font-bold">
              <span>Total</span>
              <span>{kes(total)}</span>
            </div>
            <button
              disabled={!cart.length}
              onClick={() => setPaying(true)}
              className="w-full rounded-lg bg-brand-600 py-4 text-lg font-semibold text-white hover:bg-brand-700 disabled:opacity-40"
            >
              Take payment
            </button>
          </div>
        </aside>
      </main>

      {product && <ConfigureDialog product={product} colours={boot.colours} rules={boot.rules} onAdd={addLine} onClose={() => setConfiguring(null)} />}
      {paying && <PayDialog total={total} mpesa={boot.mpesa} online={online} reference={boot.terminal.code} defaultPhone={customer.phone} onComplete={completeSale} onClose={() => setPaying(false)} />}
      {receipt && <Receipt sale={receipt} location={boot.location.name} onClose={() => setReceipt(null)} />}
    </div>
  );
}
