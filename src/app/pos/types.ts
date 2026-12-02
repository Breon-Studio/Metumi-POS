import type { Licence } from "@/lib/licence";
import type { CatProduct, CatSku, CatBase } from "@/server/catalogue";
import type { EtimsSignature } from "@/db/schema";
import type { ReceiptBusinessInfo } from "@/components/TaxReceipt";
import type { DealRule } from "@/lib/pricing";

export type { CatProduct, CatSku, CatBase };

export type PosCustomer = {
  id: number;
  name: string;
  phone: string | null;
  company: string | null;
  kraPin: string | null;
  /** cash | mpesa | card | credit */
  preferredMethod: string | null;
  mpesaPhone: string | null;
  creditAllowed: boolean;
  creditLimit: number;
  /** what they owe now (KES) */
  balance: number;
};

export type Colour = { id: number; chart: string; code: string; name: string; hex: string; family: string | null };
export type Rule = readonly [colourId: number, productId: number | null, baseName: string, formula: unknown];

export type Bootstrap = {
  generatedAt: string;
  user: { id: number; name: string; username: string; role: "admin" | "manager" | "cashier" };
  terminal: { id: number; code: string; name: string };
  location: { id: number; code: string; name: string };
  lastNumber: number;
  mpesa: "off" | "test" | "sandbox" | "production";
  products: CatProduct[];
  colours: Colour[];
  rules: Rule[];
  customers: PosCustomer[];
  /** sample data is loaded (show a badge) */
  demo?: boolean;
  licence?: Licence | null;
  /** printed at the top of every receipt */
  business: ReceiptBusinessInfo;
  /** running and upcoming deals (older cached copies may not have it) */
  deals?: DealRule[];
  /** best sellers and most-mixed shades, best first (older cached copies may not have it) */
  popular?: { products: number[]; colours: number[] };
};

export type CartLine = {
  key: string;
  skuId: number;
  productId: number;
  description: string;
  qty: number;
  /** shelf price when added; bulk prices and deals are worked out from this (see pricedCart) */
  unitPrice: number;
  tintFee: number;
  discount: number;
  allowFraction: boolean;
  /** filled in by pricing: the shelf price, and what lowered it */
  listPrice?: number;
  priceRule?: "bulk" | "deal" | null;
  priceNote?: string | null;
  dealId?: number | null;
  colour?: { id?: number; chart: string; code: string; name: string; hex: string } | null;
  baseName?: string | null;
  formula?: unknown;
  baseConfirmed?: boolean;
};

export type Payment = {
  method: "cash" | "mpesa_stk" | "mpesa_manual" | "card" | "credit";
  amount: number;
  tendered?: number;
  reference?: string;
  phone?: string;
  checkoutRequestId?: string;
};

export type CompletedSale = {
  id: string;
  number: string;
  soldAt: string;
  lines: CartLine[];
  payments: Payment[];
  subtotal: number;
  discount: number;
  total: number;
  customerName?: string;
  customerPhone?: string;
  /** balance on account after this sale, when it was a customer's sale */
  customerBalance?: number | null;
  customerKraPin?: string | null;
  /** KRA eTIMS signing result */
  etimsStatus: string;
  etims?: EtimsSignature | null;
  cashier: string;
  synced: boolean;
};

export const lineTotal = (l: Pick<CartLine, "qty" | "unitPrice" | "tintFee" | "discount">) =>
  Math.round(l.qty * (l.unitPrice + l.tintFee)) - l.discount;

/** 254712345678 → 0712 345 678 (display only) */
export function displayPhone(p: string | null | undefined): string {
  if (!p) return "";
  const m = p.match(/^254(\d{3})(\d{3})(\d{3})$/);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : p;
}

/** Credit the customer can still use; Infinity when no limit is set. */
export const creditAvailable = (c: PosCustomer) => (!c.creditAllowed ? 0 : c.creditLimit > 0 ? Math.max(0, c.creditLimit - c.balance) : Infinity);
