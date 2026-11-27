/**
 * How each website product is set up for tinting when the stock system is first seeded.
 * Keys are the website's product ids (p0, p1 …).
 *
 * THESE ARE STARTING ASSUMPTIONS. Confirm them with Metumi against the current Crown and
 * DuraCoat base price lists before go-live, then change them here or in Back office → Products.
 *
 *  multi:  sold in Brilliant White plus Pastel / Accent / Deep tint bases. A colour picks its base.
 *  single: one white base that every colour is tinted from (e.g. Covermatt). tintFee is
 *          added per tin when tinted.
 *  fixed:  a short list of ready-mixed colours (road marking paint).
 *  (anything not listed is "none": no colour choice)
 */
export type TintSetup =
  | { mode: "multi"; bases?: string[] }
  | { mode: "single"; base?: string; tintFee?: Record<string, number> | number }
  | { mode: "fixed"; colours: { name: string; hex: string }[] };

export const MULTI_BASES = ["Brilliant White", "Pastel", "Accent", "Deep"];

const ROAD = [
  { name: "Road Yellow", hex: "#F2C200" },
  { name: "Road White", hex: "#F4F4F0" },
];

export const TINT_SETUP: Record<string, TintSetup> = {
  // DuraCoat (Basco)
  p0: { mode: "multi" }, // DuraCoat Vinyl Silk
  p2: { mode: "multi" }, // DuraCoat Vinyl Matt Deluxe
  p8: { mode: "multi" }, // DuraCoat Silicon Exterior Emulsion
  p12: { mode: "multi" }, // DuraCoat Super Gloss
  p13: { mode: "multi" }, // DuraCoat Aqua Gloss Enamel
  p14: { mode: "multi" }, // DuraCoat Eggshell Enamel
  p1: { mode: "single" }, // DuraCoat Superfast
  p3: { mode: "single" }, // DuraCoat Clearsil
  p9: { mode: "single" }, // DuraCoat Rainshield White
  p68: { mode: "fixed", colours: ROAD }, // DuraCoat Road Marking Paint

  // Crown
  p5: { mode: "multi" }, // Crown Silk Vinyl Emulsion
  p7: { mode: "multi" }, // Crown Vinyl Matt Emulsion Luxury
  p10: { mode: "multi" }, // Crown Ultraguard Silicone
  p15: { mode: "multi" }, // Crown Supergloss
  p17: { mode: "multi" }, // Crown Aqua Glow
  p18: { mode: "multi" }, // Crown Eggshell
  p16: { mode: "single" }, // Crown Vesta Gloss
  // Covermatt: website already charges +200 per tin for tinted (20L 4300→4500, 4L 1100→1300, 1L 600→800)
  p6: { mode: "single", tintFee: 200 },
  p70: { mode: "fixed", colours: ROAD }, // Crown Roadline Paint

  // Others
  p136: { mode: "single" }, // Hermosa Super Covermatt
};

/** Brand → colour chart and SKU code prefix. */
export const BRANDS: Record<string, { display?: string; chart?: "crown" | "duracoat"; prefix: string }> = {
  Basco: { display: "Basco / DuraCoat", chart: "duracoat", prefix: "DUR" },
  Crown: { chart: "crown", prefix: "CRN" },
  Crystal: { prefix: "CRY" },
  General: { prefix: "GEN" },
  Gokul: { prefix: "GOK" },
  "Hermosa Paints": { prefix: "HRM" },
  Licon: { prefix: "LIC" },
  Other: { prefix: "GEN" },
  Plascon: { prefix: "PLS" },
  Seweco: { prefix: "SWC" },
  Solai: { prefix: "SOL" },
};
