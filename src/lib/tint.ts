/**
 * Tint base resolution. Shared by the server and the offline POS, so it must stay pure.
 *
 * Order of precedence:
 *  1. a product-specific rule (from the tinting machine export or set by staff)
 *  2. a chart-wide rule for that colour
 *  3. a suggestion from the colour's lightness/saturation (flagged: confirm on the machine)
 */

export type BaseOption = { id: number; name: string; tier: number; sellUntinted: boolean };
export type BaseRule = { baseName: string; formula?: unknown; source?: string };

export type BaseResolution = {
  base: BaseOption | null;
  /** tier the colour wants (Pastel/Accent/Deep), before mapping to what the product has */
  wanted: string;
  source: "product_rule" | "chart_rule" | "suggested" | "single_base";
  /** true when the product's bases can't reach the wanted depth (e.g. a deep red in Covermatt) */
  upgradeAdvised: boolean;
  formula?: unknown;
};

const TIER_ORDER = ["Brilliant White", "White", "Pastel", "Medium", "Accent", "Deep", "Clear"];

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const m = hex.replace("#", "");
  const r = parseInt(m.slice(0, 2), 16) / 255;
  const g = parseInt(m.slice(2, 4), 16) / 255;
  const b = parseInt(m.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}

/** Rough depth estimate. Real base choice comes from the manufacturer's formula database. */
export function suggestTier(hex: string): "Pastel" | "Accent" | "Deep" {
  const { s, l } = hexToHsl(hex);
  if (l >= 0.78) return "Pastel";
  if (l < 0.35) return "Deep";
  if (s > 0.55 && l < 0.6) return "Deep";
  if (l >= 0.62 && s < 0.45) return "Pastel";
  return "Accent";
}

export function resolveBase(
  bases: BaseOption[],
  colourHex: string,
  productRule?: BaseRule | null,
  chartRule?: BaseRule | null,
): BaseResolution {
  const sorted = [...bases].sort((a, b) => a.tier - b.tier);
  if (sorted.length === 0) {
    return { base: null, wanted: "", source: "single_base", upgradeAdvised: false };
  }

  const rule = productRule ?? chartRule ?? null;
  const wanted = rule?.baseName ?? suggestTier(colourHex);
  const source: BaseResolution["source"] = productRule ? "product_rule" : chartRule ? "chart_rule" : "suggested";

  if (sorted.length === 1) {
    const wantedRank = TIER_ORDER.indexOf(wanted);
    return {
      base: sorted[0],
      wanted,
      source: rule ? source : "single_base",
      // a single white base can do pastels; anything deeper may not reach the shade
      upgradeAdvised: wantedRank >= TIER_ORDER.indexOf("Accent"),
      formula: rule?.formula,
    };
  }

  const exact = sorted.find((b) => b.name.toLowerCase() === wanted.toLowerCase());
  if (exact) return { base: exact, wanted, source, upgradeAdvised: false, formula: rule?.formula };

  // product lacks that tier: take the nearest deeper base, else the deepest available
  const wantedRank = TIER_ORDER.indexOf(wanted);
  const tintable = sorted.filter((b) => !/white/i.test(b.name) || sorted.length === 1);
  const deeper = tintable.find((b) => TIER_ORDER.indexOf(b.name) >= wantedRank);
  const pick = deeper ?? tintable[tintable.length - 1] ?? sorted[sorted.length - 1];
  return { base: pick, wanted, source, upgradeAdvised: !deeper, formula: rule?.formula };
}
