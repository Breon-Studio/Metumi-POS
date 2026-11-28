import "server-only";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { effectiveTaxType } from "@/lib/tax";
import type { ReceiptData } from "@/components/TaxReceipt";
import { receiptBusiness } from "./etims/config";

const CHART: Record<string, string> = { crown: "Crown", duracoat: "DuraCoat" };
const PAY_LABEL: Record<string, string> = { cash: "Cash", card: "Card", credit: "On account", mpesa_stk: "M-Pesa", mpesa_manual: "M-Pesa" };

/** Everything needed to (re)print a sale's eTIMS tax invoice. */
export async function receiptDataFor(saleId: string, copy = true): Promise<ReceiptData | null> {
  const [row] = await db
    .select({ sale: s.sales, cashier: s.users.name, kraPin: s.customers.kraPin })
    .from(s.sales)
    .leftJoin(s.users, eq(s.users.id, s.sales.cashierId))
    .leftJoin(s.customers, eq(s.customers.id, s.sales.customerId))
    .where(eq(s.sales.id, saleId));
  if (!row) return null;
  const { sale } = row;
  const business = receiptBusiness();
  const lines = await db
    .select({ l: s.saleLines, taxType: s.products.taxType })
    .from(s.saleLines)
    .innerJoin(s.skus, eq(s.skus.id, s.saleLines.skuId))
    .innerJoin(s.products, eq(s.products.id, s.skus.productId))
    .where(eq(s.saleLines.saleId, saleId))
    .orderBy(s.saleLines.id);
  const pays = await db.select().from(s.payments).where(eq(s.payments.saleId, saleId));
  const tendered = pays.reduce((a, p) => a + (p.tendered ?? p.amount), 0);
  const ledger = sale.customerId
    ? await db.select({ amount: s.customerLedger.amount, saleId: s.customerLedger.saleId, id: s.customerLedger.id }).from(s.customerLedger).where(eq(s.customerLedger.customerId, sale.customerId)).orderBy(s.customerLedger.id)
    : [];
  // the account balance as it stood straight after this sale
  const lastForSale = ledger.findLastIndex((e) => e.saleId === saleId);
  const accountBalance = lastForSale >= 0 ? ledger.slice(0, lastForSale + 1).reduce((a, e) => a + e.amount, 0) : null;

  return {
    business,
    number: sale.number,
    soldAt: sale.soldAt,
    cashier: row.cashier,
    customer: sale.customerName ? { name: sale.customerName, phone: sale.customerPhone, kraPin: row.kraPin } : null,
    lines: lines.map(({ l, taxType }) => ({
      description: l.description,
      colour: l.colourName ? `${l.colourName}${l.colourCode && l.colourChart ? ` (${CHART[l.colourChart] ?? ""} ${l.colourCode})` : ""}` : null,
      qty: Number(l.qty),
      unitPrice: l.unitPrice + l.tintFee,
      total: l.lineTotal,
      taxType: effectiveTaxType(taxType, business.vatRegistered),
      priceNote: l.priceNote,
      listPrice: l.priceRule && l.listPrice != null ? l.listPrice + l.tintFee : null,
    })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total,
    payments: pays.map((p) => ({ label: `${PAY_LABEL[p.method] ?? p.method}${p.reference ? ` ${p.reference}` : ""}`, amount: p.tendered ?? p.amount })),
    change: Math.max(0, tendered - sale.total),
    accountBalance,
    etimsStatus: sale.etimsStatus,
    etims: sale.etimsData,
    refund: sale.etimsRefund,
    copy,
  };
}
