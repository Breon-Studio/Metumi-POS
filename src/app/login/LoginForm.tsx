"use client";

import { useState } from "react";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const f = new FormData(e.currentTarget);
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: f.get("username"), password: f.get("password") }),
        });
        setBusy(false);
        if (res.ok) window.location.href = next;
        else setError((await res.json()).error ?? "Sign in failed");
      }}
    >
      <input name="username" autoComplete="username" placeholder="Username" required className="w-full rounded border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-600" />
      <input name="password" type="password" autoComplete="current-password" placeholder="Password" required className="w-full rounded border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-600" />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button disabled={busy} className="w-full rounded bg-brand-600 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700 disabled:opacity-50">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
