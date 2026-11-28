/**
 * KRA eTIMS tax types and the VAT breakdown printed on receipts.
 * Pure: used by the server (eTIMS payload) and the till (receipt, works offline).
 *
 * Prices at Metumi are VAT-inclusive. For a 16% item: taxable = total ÷ 1.16, VAT = total − taxable.
 */

export type TaxType = "A" | "B" | "C" | "D" | "E";

export const TAX_TYPES: Record<TaxType, { label: string; rate: number }> = {
  A: { label: "Exempt", rate: 0 },
  B: { label: "VAT 16%", rate: 16 },
  C: { label: "Zero-rated", rate: 0 },
  D: { label: "Non-VAT", rate: 0 },
  E: { label: "VAT 8%", rate: 8 },
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export type TaxLine = { taxType: TaxType; total: number };
export type TaxBreakdown = {
  byType: { taxType: TaxType; label: string; rate: number; taxable: number; tax: number; total: number }[];
  taxable: number;
  tax: number;
  total: number;
};

/** When the business isn't VAT-registered every item is "D" (non-VAT). */
export function effectiveTaxType(taxType: string | null | undefined, vatRegistered: boolean): TaxType {
  if (!vatRegistered) return "D";
  return (taxType && taxType in TAX_TYPES ? taxType : "B") as TaxType;
}

/** Split a VAT-inclusive amount into taxable value and tax. */
export function splitInclusive(total: number, taxType: TaxType) {
  const rate = TAX_TYPES[taxType].rate;
  const taxable = rate ? r2(total / (1 + rate / 100)) : r2(total);
  return { taxable, tax: r2(total - taxable) };
}

export function taxBreakdown(lines: TaxLine[]): TaxBreakdown {
  const map = new Map<TaxType, number>();
  for (const l of lines) map.set(l.taxType, (map.get(l.taxType) ?? 0) + l.total);
  const byType = (Object.keys(TAX_TYPES) as TaxType[])
    .filter((t) => map.has(t))
    .map((t) => {
      const total = r2(map.get(t)!);
      const { taxable, tax } = splitInclusive(total, t);
      return { taxType: t, label: TAX_TYPES[t].label, rate: TAX_TYPES[t].rate, taxable, tax, total };
    });
  return {
    byType,
    taxable: r2(byType.reduce((a, b) => a + b.taxable, 0)),
    tax: r2(byType.reduce((a, b) => a + b.tax, 0)),
    total: r2(byType.reduce((a, b) => a + b.total, 0)),
  };
}

/** Spread a sale-level discount over its lines in proportion to their value (same rule as the reports). */
export function allocateDiscount<T extends { lineTotal: number }>(lines: T[], saleDiscount: number): (T & { net: number; share: number })[] {
  const subtotal = lines.reduce((a, l) => a + l.lineTotal, 0) || 1;
  let left = saleDiscount;
  return lines.map((l, i) => {
    const share = i === lines.length - 1 ? left : Math.round((saleDiscount * l.lineTotal) / subtotal);
    left -= share;
    return { ...l, share, net: l.lineTotal - share };
  });
}
