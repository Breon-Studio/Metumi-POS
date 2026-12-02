import { todayInNairobi } from "./dates";

/**
 * Subscription state, from PAID_UNTIL (YYYY-MM-DD, set per client by Breon Studio on Vercel).
 *   ok       nothing shown
 *   due      the last 7 days before PAID_UNTIL: reminder banner
 *   overdue  past PAID_UNTIL, inside the grace period: red banner, everything still works
 *   locked   from the day after the grace period: no new till sales or web orders.
 *            The back office stays open so the business can still see and export its data.
 * PAID_UNTIL unset = no subscription check (Breon's own demo and development).
 */
export type Licence = { status: "ok" | "due" | "overdue" | "locked"; paidUntil: string; lockOn: string };

export const BILLING_CONTACT = "Breon Studio · info@breon.studio";

const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

export function licenceState(paidUntil: string | undefined, graceDays = 7, now = new Date()): Licence | null {
  if (!paidUntil) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidUntil)) throw new Error(`PAID_UNTIL must be YYYY-MM-DD, got "${paidUntil}"`);
  const today = todayInNairobi(now);
  const lockOn = addDays(paidUntil, graceDays + 1);
  const status = today >= lockOn ? "locked" : today > paidUntil ? "overdue" : today > addDays(paidUntil, -7) ? "due" : "ok";
  return { status, paidUntil, lockOn };
}

/**
 * True when a sale made at `soldAt` falls on or after the lock day (Nairobi). Sales made before it still sync.
 * Uses lockOn rather than status so a till left open (with yesterday's copy) still locks at midnight.
 */
export function soldAfterLock(l: Licence | null | undefined, soldAt: string | Date) {
  return !!l && todayInNairobi(new Date(soldAt)) >= l.lockOn;
}

/** "5 Jan 2027" */
export const longDay = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
