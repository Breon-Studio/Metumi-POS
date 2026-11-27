import Link from "next/link";

export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {sub && <p className="text-sm text-stone-500">{sub}</p>}
      </div>
      <div className="ml-auto flex gap-2">{actions}</div>
    </div>
  );
}

export function Card({ title, children, className = "" }: { title?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-stone-200 bg-white ${className}`}>
      {title && <h2 className="border-b px-4 py-3 font-semibold">{title}</h2>}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="text-sm text-stone-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

export const btn = "inline-flex items-center rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-40";
export const btnGhost = "inline-flex items-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium hover:bg-stone-50";
export const input = "rounded-lg border border-stone-300 px-3 py-2 text-sm";
export const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-stone-500";
export const td = "px-3 py-2 text-sm";

export function LinkBtn({ href, children, ghost }: { href: string; children: React.ReactNode; ghost?: boolean }) {
  return (
    <Link href={href} className={ghost ? btnGhost : btn}>
      {children}
    </Link>
  );
}

export function StatusPill({ status }: { status: string }) {
  const c: Record<string, string> = {
    completed: "bg-emerald-100 text-emerald-800",
    confirmed: "bg-sky-100 text-sky-800",
    fulfilled: "bg-emerald-100 text-emerald-800",
    open: "bg-amber-100 text-amber-800",
    pending: "bg-amber-100 text-amber-800",
    pending_payment: "bg-amber-100 text-amber-800",
    voided: "bg-stone-200 text-stone-600",
    cancelled: "bg-stone-200 text-stone-600",
    failed: "bg-red-100 text-red-700",
  };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c[status] ?? "bg-stone-100"}`}>{status.replace("_", " ")}</span>;
}
