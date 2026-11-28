import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { countsAsFiled, integrityChecks, loadLedger, totalsOf, type Check, type Ledger, type LedgerSale, type Totals } from "./ledger";
import { receiptBusiness } from "./etims/config";
import { BRAND } from "@brand/brand";

/**
 * Annual sales & VAT report: the year → each month → each day, plus an invoice register.
 * Months are shown as filed: a sale stays in the month it was sold even if it is voided in a
 * later month, and that void appears as a credit note in the month it happened.
 */

export type DayRow = { date: string; totals: Totals; first: string | null; last: string | null; signed: number; voids: number; voidsValue: number };
export type MonthBlock = {
  key: string; // 2026-01
  label: string; // January 2026
  sheet: string; // Jan 2026
  start: string;
  end: string;
  totals: Totals;
  days: DayRow[];
  /** sales from earlier months voided in this month */
  creditNotes: LedgerSale[];
  creditNotesValue: number;
  creditNotesTaxable: number;
  creditNotesVat: number;
  repayments: number;
  repaymentsByMethod: Record<string, number>;
};

export type AnnualReport = {
  year: number;
  from: string;
  to: string;
  partial: boolean;
  business: ReturnType<typeof receiptBusiness>;
  location: string;
  ledger: Ledger;
  months: MonthBlock[];
  year_: Totals;
  checks: Check[];
  products: { brand: string | null; category: string | null; product: string; size: string; base: string | null; qty: number; net: number; cost: number; profit: number; missingCost: boolean }[];
  /** every receipt in the year (incl. voided) for the register */
  register: LedgerSale[];
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const r2 = (n: number) => Math.round(n * 100) / 100;

export async function getAnnualReport(year: number, today: string): Promise<AnnualReport> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("Year out of range");
  const from = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const to = today < yearEnd ? today : yearEnd;
  if (to < from) throw new Error("That year hasn't started");
  const ledger = await loadLedger(from, to);
  const [loc] = (await db.execute(sql`select name from locations where is_web_fulfilment limit 1`)).rows as { name: string }[];
  const repayRows = (
    await db.execute(sql`
      select to_char(created_at at time zone 'Africa/Nairobi', 'YYYY-MM') m, coalesce(method, 'other') method, (-sum(amount))::int amount
      from customer_ledger where kind = 'payment' and (created_at at time zone 'Africa/Nairobi')::date between ${from}::date and ${to}::date
      group by 1, 2`)
  ).rows as { m: string; method: string; amount: number }[];

  const lastMonth = Number(to.slice(5, 7)) - 1;
  const months: MonthBlock[] = [];
  for (let m = 0; m <= lastMonth; m++) {
    const key = `${year}-${pad(m + 1)}`;
    const start = `${key}-01`;
    const fullEnd = `${key}-${pad(lastDay(year, m))}`;
    const end = fullEnd < to ? fullEnd : to;
    const inMonth = ledger.sales.filter((x) => x.day >= start && x.day <= end);
    const filed = (x: LedgerSale) => countsAsFiled(x, fullEnd);
    const days: DayRow[] = [];
    for (let d = 1; `${key}-${pad(d)}` <= end; d++) {
      const date = `${key}-${pad(d)}`;
      const sales = inMonth.filter((x) => x.day === date);
      const counted = sales.filter(filed);
      const nums = counted.filter((x) => x.channel === "pos").map((x) => x.number).sort();
      days.push({
        date,
        totals: totalsOf(sales, filed),
        first: nums[0] ?? null,
        last: nums.at(-1) ?? null,
        signed: counted.filter((x) => x.etimsStatus === "signed").length,
        voids: sales.filter((x) => !filed(x)).length,
        voidsValue: sales.filter((x) => !filed(x)).reduce((a, x) => a + x.total, 0),
      });
    }
    // credit notes in this month for sales of earlier months (this year or last)
    const creditNotes = [...ledger.sales, ...ledger.voidedFromEarlier].filter((x) => x.voidDay && x.voidDay >= start && x.voidDay <= end && x.day < start && (x.channel === "pos" || x.etimsInvoiceNo != null));
    const repaymentsByMethod: Record<string, number> = {};
    for (const r of repayRows.filter((x) => x.m === key)) repaymentsByMethod[r.method] = (repaymentsByMethod[r.method] ?? 0) + r.amount;
    months.push({
      key,
      label: `${MONTHS[m]} ${year}`,
      sheet: `${MONTHS[m].slice(0, 3)} ${year}`,
      start,
      end,
      totals: totalsOf(inMonth, filed),
      days,
      creditNotes,
      creditNotesValue: creditNotes.reduce((a, x) => a + x.total, 0),
      creditNotesTaxable: r2(creditNotes.reduce((a, x) => a + x.taxable, 0)),
      creditNotesVat: r2(creditNotes.reduce((a, x) => a + x.vat, 0)),
      repayments: Object.values(repaymentsByMethod).reduce((a, b) => a + b, 0),
      repaymentsByMethod,
    });
  }

  // year = sum of months as filed (so the year ties to the months exactly)
  const monthEnd = (day: string) => `${day.slice(0, 7)}-${pad(lastDay(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1))}`;
  const filedAll = ledger.sales.filter((x) => countsAsFiled(x, monthEnd(x.day)));
  const year_ = totalsOf(filedAll, () => true);
  year_.voids = ledger.sales.length - filedAll.length;
  const filedSet = new Set(filedAll);
  year_.voidsValue = ledger.sales.filter((x) => !filedSet.has(x)).reduce((a, x) => a + x.total, 0);

  const prod = new Map<string, AnnualReport["products"][number]>();
  for (const x of filedAll)
    for (const l of x.lines) {
      const p = prod.get(l.skuCode) ?? { brand: l.brand, category: l.category, product: l.product, size: l.size, base: l.base, qty: 0, net: 0, cost: 0, profit: 0, missingCost: false };
      p.qty += l.qty;
      p.net += l.net;
      if (l.cost == null) p.missingCost = true;
      else {
        p.cost += l.cost;
        p.profit += l.profit ?? 0;
      }
      prod.set(l.skuCode, p);
    }

  const checks = await integrityChecks(ledger);
  // the months must add up to the year, and the days to each month
  const dayMismatch = months.filter((m) => m.days.reduce((a, d) => a + d.totals.net, 0) !== m.totals.net || r2(m.days.reduce((a, d) => a + d.totals.vat, 0)) !== m.totals.vat);
  checks.unshift({
    area: "Totals",
    check: "Days add up to each month, months add up to the year",
    result: !dayMismatch.length && months.reduce((a, m) => a + m.totals.net, 0) === year_.net ? "PASS" : "FAIL",
    detail: dayMismatch.length ? `Differences in ${dayMismatch.map((m) => m.label).join(", ")}` : `${months.length} months, ${months.reduce((a, m) => a + m.days.length, 0)} days; the workbook also re-adds these with live formulas`,
  });
  const lateVoids = ledger.sales.filter((x) => !x.counted && countsAsFiled(x, monthEnd(x.day)));
  if (lateVoids.length)
    checks.push({ area: "Voids", check: "Sales voided after their month closed", result: "INFO", detail: `${lateVoids.length} sale(s) stay in the month they were sold and are reversed by a credit note in the month of the void: ${lateVoids.map((x) => `${x.number} (${x.day} → ${x.voidDay})`).join(", ")}` });

  return {
    year,
    from,
    to,
    partial: to < yearEnd,
    business: receiptBusiness(),
    location: loc?.name ?? BRAND.name,
    ledger,
    months,
    year_,
    checks,
    products: [...prod.values()].sort((a, b) => b.net - a.net),
    register: [...ledger.sales].sort((a, b) => a.soldAt.getTime() - b.soldAt.getTime()),
  };
}
