/**
 * THE BRAND LAYER: everything that makes a deployment one particular business.
 *
 * Breon POS core reads all business identity from this folder:
 *   brand.ts     name, contact details, colours, labels, feature switches (this file)
 *   theme.css    the colour and font tokens for the screens (Tailwind)
 *   logo.png     the logo (copied to /public and embedded in Excel reports by `npm run brand`)
 *   seed/        the starting catalogue, colour charts and tint set-up
 *   demo.ts      who the sample suppliers, customers and deals are in the demo data
 *
 * This copy is a neutral sample ("Breon Demo Hardware"). To set up a new business, replace this
 * folder (see README → New business) and run `npm run brand`. Nothing in src/ should need to change.
 */

export const BRAND = {
  /** short name used in sentences: "Owed to Breon Demo", "Breon Demo owes" */
  shortName: "Breon Demo",
  /** full trading name */
  name: "Breon Demo Hardware",
  /** app title in the browser tab and the installed till app */
  appName: "Breon Stock & POS",
  tillAppName: "Breon POS",
  /** printed at the top of receipts and tax invoices (can be overridden with BUSINESS_* env vars) */
  receipt: {
    name: "BREON DEMO HARDWARE",
    address: "Moi Avenue, Nairobi",
    phone: "0700 000 000",
    /** last line of every receipt (blank for none) */
    footer: "Thank you for shopping with us.",
  },
  /** the shop's own website, which the catalogue feed and web orders connect to (blank if none) */
  website: "",
  websiteLabel: "",
  /** where the main shop is (shown on the dashboard) */
  locationLabel: "Moi Avenue · Nairobi",
  /** the main shop, created when the database is first seeded (also where web orders are fulfilled) */
  mainLocation: { code: "MAIN", name: "Main shop (Moi Avenue)" },
  /** M-Pesa STK push description (max 13 characters) */
  mpesaDescription: "Breon Demo",
  /** short prefix for file names of downloads: Breon-daily-sales-2026-11-27.xlsx */
  filePrefix: "Breon",
  /** prefix for cookies, browser storage and the offline database on the till (letters only; don't change once live) */
  storageKey: "breon",

  /** colours for Excel reports (ARGB); keep in step with theme.css */
  colors: {
    primary: "FF2B59C3",
    primaryDark: "FF1E428F",
    primaryTint: "FFEAF0FB",
    accent: "FFF2A93B",
    accentTint: "FFFDF3E2",
    secondary: "FF139A8E",
    secondaryTint: "FFE3F4F2",
  },
  /** the stripe under report headings */
  stripe: ["FF2B59C3", "FFF2A93B", "FF139A8E"],
  /** dot colour beside each category name */
  categoryColors: {
    Paint: "#2B59C3",
    "Painting Tools": "#F2A93B",
    "Building Materials": "#7A7C7F",
    Hardware: "#4A4C4F",
    Plumbing: "#139A8E",
    Electrical: "#C2410C",
  } as Record<string, string>,

  features: {
    /** colour tinting with bases and colour charts (paint shops); false hides the tint screens */
    tinting: true,
  },
  /** colour chart ids (as in seed/colours.json) → name shown to staff and customers */
  charts: { breon: "Breon Colours" } as Record<string, string>,
  /** quick brand filter tabs on the till (empty = no tabs); `match` is checked against the brand name, lower case */
  tillBrandTabs: [
    { id: "acme", label: "Acme Paints", match: ["acme"] },
    { id: "buildright", label: "BuildRight", match: ["buildright"] },
  ],
  /** example text in forms */
  examples: {
    supplier: "Acme Paints Ltd",
    dealBanner: "15% off all Acme paint, this weekend only",
  },
} as const;

export const chartLabel = (id: string | null | undefined) => (id ? (BRAND.charts[id] ?? id) : "");
export const categoryColor = (c: string | null | undefined) => (c && BRAND.categoryColors[c]) || "#7D7E7E";
