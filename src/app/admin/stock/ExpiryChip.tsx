import { expiryState } from "@/server/batches";

const STYLE: Record<string, string> = {
  expired: "bg-brand-600 text-white",
  "30": "bg-brand-50 text-brand-700",
  "90": "bg-amber-100 text-amber-800",
  "180": "bg-gold/20 text-charcoal",
  ok: "bg-emerald-50 text-emerald-800",
  none: "bg-stone-100 text-stone-500",
};

export function ExpiryChip({ days }: { days: number | null }) {
  const st = expiryState(days);
  const text = days == null ? "no expiry" : days < 0 ? `expired ${-days}d ago` : days === 0 ? "expires today" : days < 60 ? `${days} days left` : `${Math.round(days / 30)} months left`;
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[0.68rem] font-semibold ${STYLE[st]}`}>{text}</span>;
}
