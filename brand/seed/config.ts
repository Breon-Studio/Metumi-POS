/**
 * How each catalogue product is set up for tinting when the database is first seeded.
 * Keys are the product ids in catalogue.json. Delete the entries (and set features.tinting = false in
 * brand.ts) for a shop that doesn't tint paint.
 *
 *  multi:  sold in a white base plus tint bases (Pastel / Accent / Deep). A colour picks its base.
 *  single: one white base that every colour is tinted from. tintFee is added per tin when tinted.
 *  fixed:  a short list of ready-mixed colours.
 *  (anything not listed is "none": no colour choice)
 */
export type TintSetup =
  | { mode: "multi"; bases?: string[] }
  | { mode: "single"; base?: string; tintFee?: Record<string, number> | number }
  | { mode: "fixed"; colours: { name: string; hex: string }[] };

/** base names follow the usual paint-maker tiers, lightest first */
export const MULTI_BASES = ["Brilliant White", "Pastel", "Accent", "Deep"];

export const TINT_SETUP: Record<string, TintSetup> = {
  s1: { mode: "multi" }, // Acme Silk Emulsion
  s2: { mode: "multi" }, // Acme Matt Emulsion
  s3: { mode: "multi" }, // Acme Weatherguard Exterior
  s4: { mode: "multi" }, // Acme Quick Dry Gloss
  s5: { mode: "single", tintFee: 200 }, // Acme Economy White: white or tinted (+200 a tin)
};

/** Brand → colour chart (for tintable products) and SKU code prefix. */
export const BRANDS: Record<string, { display?: string; chart?: string; prefix: string }> = {
  "Acme Paints": { chart: "breon", prefix: "ACM" },
  AquaFlow: { prefix: "AQF" },
  Brite: { prefix: "BRT" },
  BuildRight: { prefix: "BLD" },
  Generic: { prefix: "GEN" },
  ProTools: { prefix: "PRO" },
  Solex: { prefix: "SLX" },
};
