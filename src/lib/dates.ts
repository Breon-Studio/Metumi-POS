/** YYYY-MM-DD for today in Kenya (UTC+3, no DST). */
export function todayInNairobi(now: Date = new Date()): string {
  return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}
