"use client";

import { useState } from "react";

export function RegisterButton({ terminalId, current }: { terminalId: number; current: boolean }) {
  const [done, setDone] = useState(current);
  if (done) return <span className="text-sm font-medium text-emerald-700">This device ✓</span>;
  return (
    <button
      className="text-sm text-brand-700 underline"
      onClick={async () => {
        if (!confirm("Make THIS browser the till? Any other device registered to it will stop working.")) return;
        const res = await fetch("/api/pos/register-device", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ terminalId }) });
        if (res.ok) setDone(true);
        else alert((await res.json()).error ?? "Failed");
      }}
    >
      Use this device
    </button>
  );
}
