import type { CatProduct, CatSku, CatBase } from "@/server/catalogue";

export type { CatProduct, CatSku, CatBase };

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
};

export type CartLine = {
  key: string;
  skuId: number;
  productId: number;
  description: string;
  qty: number;
  unitPrice: number;
  tintFee: number;
  discount: number;
  allowFraction: boolean;
  colour?: { id?: number; chart: string; code: string; name: string; hex: string } | null;
  baseName?: string | null;
  formula?: unknown;
  baseConfirmed?: boolean;
};

export type Payment = {
  method: "cash" | "mpesa_stk" | "mpesa_manual" | "card";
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
  cashier: string;
  synced: boolean;
};

export const lineTotal = (l: Pick<CartLine, "qty" | "unitPrice" | "tintFee" | "discount">) =>
  Math.round(l.qty * (l.unitPrice + l.tintFee)) - l.discount;
