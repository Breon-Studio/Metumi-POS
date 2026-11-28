"use client";

export function PrintButton() {
  return (
    <>
      <button onClick={() => history.back()} className="text-xs font-semibold uppercase tracking-[0.06em] text-stone-500 hover:text-charcoal">
        ← Back
      </button>
      <button onClick={() => window.print()} className="rounded bg-brand-600 px-4 py-2 text-xs font-semibold uppercase tracking-[0.08em] text-white hover:bg-brand-700">
        Print receipt
      </button>
    </>
  );
}
