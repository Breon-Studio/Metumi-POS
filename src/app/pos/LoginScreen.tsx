"use client";

import { useEffect, useState } from "react";

type Till = { terminal: { code: string; name: string } | null; users: { username: string; name: string }[] };

export function LoginScreen({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [till, setTill] = useState<Till | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/pos/users", { cache: "no-store" })
      .then((r) => r.json())
      .then(setTill)
      .catch(() => setTill({ terminal: null, users: [] }));
  }, []);

  const submit = async (code: string) => {
    if (!who) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: who, pin: code }),
    }).catch(() => null);
    setBusy(false);
    setPin("");
    if (res?.ok) onLoggedIn();
    else setError(res ? ((await res.json()).error ?? "Login failed") : "No connection. A cashier must log in once while online.");
  };

  const press = (d: string) => {
    const next = (pin + d).slice(0, 6);
    setPin(next);
  };

  if (!till) return <div className="grid h-screen place-items-center text-stone-500">Checking this device…</div>;

  if (!till.terminal) {
    return (
      <div className="grid h-screen place-items-center p-6">
        <div className="max-w-md rounded-xl bg-white p-8 shadow">
          <h1 className="text-xl font-semibold">This device is not a till yet</h1>
          <p className="mt-2 text-sm text-stone-600">
            A manager needs to register it once: sign in to the back office on this device, open <b>Tills</b> and choose
            <b> Use this device</b>.
          </p>
          <a href="/login?next=/admin/tills" className="mt-6 inline-block rounded bg-brand-600 px-4 py-2 font-medium text-white">
            Manager sign in
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="grid h-screen place-items-center bg-brand-700 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="text-center">
          <div className="text-sm text-stone-500">{till.terminal.name}</div>
          <h1 className="text-xl font-semibold">{who ? till.users.find((u) => u.username === who)?.name : "Who's selling?"}</h1>
        </div>
        {!who ? (
          <div className="mt-6 grid grid-cols-2 gap-3">
            {till.users.map((u) => (
              <button key={u.username} onClick={() => setWho(u.username)} className="rounded-lg border-2 border-stone-200 px-3 py-4 font-medium hover:border-brand-500">
                {u.name}
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="mt-6 flex justify-center gap-3">
              {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? "bg-brand-600" : "bg-stone-200"}`} />
              ))}
            </div>
            {error && <p className="mt-3 text-center text-sm text-red-600">{error}</p>}
            <div className="mt-6 grid grid-cols-3 gap-3">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button key={d} onClick={() => press(d)} className="rounded-lg bg-stone-100 py-4 text-xl font-semibold hover:bg-stone-200">
                  {d}
                </button>
              ))}
              <button onClick={() => { setWho(null); setPin(""); setError(null); }} className="rounded-lg py-4 text-sm text-stone-500">
                Back
              </button>
              <button onClick={() => press("0")} className="rounded-lg bg-stone-100 py-4 text-xl font-semibold hover:bg-stone-200">
                0
              </button>
              <button disabled={pin.length < 4 || busy} onClick={() => submit(pin)} className="rounded-lg bg-brand-600 py-4 font-semibold text-white disabled:opacity-40">
                {busy ? "…" : "Enter"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
