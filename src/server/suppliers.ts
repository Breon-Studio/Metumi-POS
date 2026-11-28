import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export type SupplierSummary = {
  id: number;
  name: string;
  contactName: string | null;
  phone: string | null;
  termsDays: number;
  active: boolean;
  owed: number;
  overdue: number;
  dueSoon: number; // due within 7 days, not yet overdue
  oldestDue: Date | null; // earliest due date still unpaid
  lastDelivery: Date | null;
  bought30: number;
  paid30: number;
};

type LedgerRow = { supplier_id: number; amount: number; due_date: string | null; created_at: string; kind: string };

/**
 * What the business owes each supplier, and how much of it is overdue.
 * Payments and credit notes are applied to the oldest invoices first.
 */
export async function supplierSummaries(includeArchived = false): Promise<SupplierSummary[]> {
  const [sups, ledger, deliveries] = await Promise.all([
    db.execute(sql`select id, name, contact_name, phone, terms_days, active from suppliers ${includeArchived ? sql`` : sql`where active`} order by name`),
    db.execute(sql`select supplier_id, amount, due_date, created_at, kind from supplier_ledger order by created_at, id`),
    db.execute(sql`select supplier_id, max(created_at) last from goods_receipts where supplier_id is not null group by 1`),
  ]);
  const bySupplier = new Map<number, LedgerRow[]>();
  for (const r of ledger.rows as LedgerRow[]) {
    const list = bySupplier.get(Number(r.supplier_id)) ?? [];
    list.push(r);
    bySupplier.set(Number(r.supplier_id), list);
  }
  const last = new Map((deliveries.rows as { supplier_id: number; last: string }[]).map((d) => [Number(d.supplier_id), new Date(d.last)]));
  const now = Date.now();
  const monthAgo = now - 30 * 86400_000;

  return (sups.rows as Record<string, unknown>[]).map((s) => {
    const id = Number(s.id);
    const rows = bySupplier.get(id) ?? [];
    const aged = ageInvoices(rows);
    return {
      id,
      name: String(s.name),
      contactName: (s.contact_name as string) ?? null,
      phone: (s.phone as string) ?? null,
      termsDays: Number(s.terms_days),
      active: Boolean(s.active),
      owed: rows.reduce((a, r) => a + Number(r.amount), 0),
      overdue: aged.filter((i) => i.due && i.due.getTime() < now).reduce((a, i) => a + i.open, 0),
      dueSoon: aged.filter((i) => i.due && i.due.getTime() >= now && i.due.getTime() < now + 7 * 86400_000).reduce((a, i) => a + i.open, 0),
      oldestDue: aged.find((i) => i.open > 0)?.due ?? null,
      lastDelivery: last.get(id) ?? null,
      bought30: rows.filter((r) => r.kind === "invoice" && new Date(r.created_at).getTime() > monthAgo).reduce((a, r) => a + Number(r.amount), 0),
      paid30: -rows.filter((r) => r.kind === "payment" && new Date(r.created_at).getTime() > monthAgo).reduce((a, r) => a + Number(r.amount), 0),
    };
  });
}

/** Remaining unpaid amount on each invoice (FIFO), oldest first. */
export function ageInvoices(rows: { amount: number | string; due_date: string | Date | null; created_at: string | Date }[]) {
  let credit = rows.filter((r) => Number(r.amount) < 0).reduce((a, r) => a - Number(r.amount), 0);
  const out: { created: Date; due: Date | null; amount: number; open: number }[] = [];
  for (const r of rows.filter((x) => Number(x.amount) > 0)) {
    const amount = Number(r.amount);
    const covered = Math.min(amount, credit);
    credit -= covered;
    out.push({ created: new Date(r.created_at), due: r.due_date ? new Date(r.due_date) : null, amount, open: amount - covered });
  }
  return out;
}

export const SUPPLIER_PAY_METHODS: Record<string, string> = {
  bank: "Bank transfer",
  mpesa: "M-Pesa (paybill / till)",
  cash: "Cash",
  cheque: "Cheque",
};
