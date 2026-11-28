/**
 * THE BRAND LAYER: everything that makes this deployment Metumi rather than another shop.
 *
 * Breon POS core reads all business identity from this folder:
 *   brand.ts     name, contact details, colours, labels, feature switches (this file)
 *   theme.css    the colour and font tokens for the screens (Tailwind)
 *   logo.png     the logo (copied to /public and embedded in Excel reports by `npm run brand`)
 *   seed/        the starting catalogue, colour charts and tint set-up
 *   demo.ts      who the sample suppliers, deals and branches are in the demo data
 *
 * To re-skin for another business, replace this folder and run `npm run brand`. Nothing in src/ should
 * need to change.
 */

export const BRAND = {
  /** short name used in sentences: "Owed to Metumi", "Metumi owes" */
  shortName: "Metumi",
  /** full trading name */
  name: "Metumi Paints Centre",
  /** app title in the browser tab and the installed till app */
  appName: "Metumi Stock & POS",
  tillAppName: "Metumi POS",
  /** printed at the top of receipts and tax invoices (can be overridden with BUSINESS_* env vars) */
  receipt: {
    name: "METUMI PAINTS CENTRE",
    address: "Kiambu Road, Thindigua",
    phone: "0759 169 436",
    /** last line of every receipt */
    footer: "Keep this receipt: tint codes let us match your colour again.",
  },
  /** the shop's own website, which the catalogue feed and web orders connect to (blank if none) */
  website: "https://metumipaints.com",
  websiteLabel: "metumipaints.com",
  /** where the main shop is (shown on the dashboard) */
  locationLabel: "Thindigua · Kiambu Road",
  /** the main shop, created when the database is first seeded (also where web orders are fulfilled) */
  mainLocation: { code: "THD", name: "Thindigua (Kiambu Road)" },
  /** M-Pesa STK push description (max 13 characters) */
  mpesaDescription: "Metumi Paints",
  /** short prefix for file names of downloads: Metumi-daily-sales-2026-11-27.xlsx */
  filePrefix: "Metumi",
  /** prefix for cookies, browser storage and the offline database on the till */
  storageKey: "metumi",

  /** colours for Excel reports (ARGB); keep in step with theme.css */
  colors: {
    primary: "FFE30613",
    primaryDark: "FFB8050F",
    primaryTint: "FFFDECED",
    accent: "FFFDB913",
    accentTint: "FFFFF7DC",
    secondary: "FF0072BC",
    secondaryTint: "FFE6F1F9",
  },
  /** the three-colour stripe under report headings */
  stripe: ["FFE30613", "FFFDB913", "FF0072BC"],
  /** dot colour beside each category name */
  categoryColors: {
    "Interior Emulsion": "#0072BC",
    "Exterior Paint": "#d49a0e",
    "Gloss & Enamel": "#E30613",
    "Wood Finishes & Varnishes": "#8a5a2b",
    "Primers, Sealers & Undercoats": "#6b6d70",
    "Fillers & Skimcoats": "#7a7c7f",
    "Adhesives & Grouts": "#2e7d32",
    Waterproofing: "#005a96",
    "Specialty & Decorative": "#1a1a1a",
    "Thinners & Solvents": "#b8860b",
    "Accessories & Tools": "#4a4c4f",
  } as Record<string, string>,

  /** what the features are called / whether they're on */
  features: {
    /** colour tinting with bases and colour charts (paint shops) */
    tinting: true,
  },
  /** colour chart ids (as in seed/colours.json) → name shown to staff and customers */
  charts: { crown: "Crown", duracoat: "DuraCoat" } as Record<string, string>,
  /** quick brand filter tabs on the till; `match` is checked against the brand name, lower case */
  tillBrandTabs: [
    { id: "crown", label: "Crown", match: ["crown"] },
    { id: "duracoat", label: "DuraCoat", match: ["duracoat", "basco"] },
  ],
  /** example text in forms */
  examples: {
    supplier: "Crown Paints Kenya PLC",
    dealBanner: "Up to 20% off Crown emulsions, this weekend only",
  },
} as const;

export const chartLabel = (id: string | null | undefined) => (id ? (BRAND.charts[id] ?? id) : "");
export const categoryColor = (c: string | null | undefined) => (c && BRAND.categoryColors[c]) || "#7D7E7E";
