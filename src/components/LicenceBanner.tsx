import { BILLING_CONTACT, longDay, type Licence } from "@/lib/licence";

/** Subscription reminder for the back office and the till. Renders nothing while paid up. */
export function LicenceBanner({ licence }: { licence: Licence | null | undefined }) {
  if (!licence || licence.status === "ok") return null;
  const text = {
    due: `Your subscription renews on ${longDay(licence.paidUntil)}. Please pay before then to keep selling without interruption.`,
    overdue: `Your subscription was due on ${longDay(licence.paidUntil)}. The till will stop taking new sales on ${longDay(licence.lockOn)} unless it is renewed.`,
    locked: `Your subscription has lapsed. The till can't take new sales or web orders until it is renewed. Reports and exports still work.`,
  }[licence.status];
  return (
    <div
      role={licence.status === "due" ? "status" : "alert"}
      className={`border-b px-4 py-2 text-center text-xs md:px-10 ${licence.status === "due" ? "border-gold/40 bg-gold/15 text-charcoal" : "border-red-700 bg-red-600 text-white"}`}
    >
      {text} Contact {BILLING_CONTACT}.
    </div>
  );
}
