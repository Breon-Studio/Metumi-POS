/**
 * Sample data for this brand's demo (scripts/demo-data.ts). Only used while demo data is loaded.
 * The generator works with any catalogue; this file tells it which brands, suppliers and categories
 * to use so the demo looks like this business.
 */

export type DemoCustomer = {
  name: string;
  company?: string;
  /** trade buyers buy bigger sizes and more often */
  kind: "contractor" | "painter" | "home";
  pays: "mpesa" | "cash" | "card" | "credit";
  creditLimit?: number;
  freq: number;
  neverRepays?: boolean;
  openingBalance?: number;
};

export type DemoSupplier = {
  /** brands (catalogue names, or display names) this supplier delivers; empty = everything else */
  brands: string[];
  name: string;
  contact: string;
  terms: number;
  pay: string;
  invoicePrefix: string;
  /** how they get paid: on time by bank or M-Pesa; "firstHalfPaid" leaves the oldest invoice half paid (overdue); "codSometimes" pays half the deliveries in cash */
  paidBy: "bank" | "mpesa";
  pattern?: "firstHalfPaid" | "codSometimes";
};

export const DEMO = {
  customers: [
    { name: "Joseph Kamau", company: "Kamau Builders", kind: "contractor", pays: "credit", creditLimit: 120000, freq: 9 },
    { name: "Esther Wanjiku", company: "Wanjiku Interiors", kind: "contractor", pays: "credit", creditLimit: 60000, freq: 6 },
    { name: "Brian Otieno", company: "Otieno Plumbing & Electrical", kind: "contractor", pays: "credit", creditLimit: 50000, freq: 6 },
    { name: "Faith Achieng", company: "Hilltop Apartments", kind: "contractor", pays: "credit", creditLimit: 40000, freq: 2, neverRepays: true, openingBalance: 12500 },
    { name: "David Mwangi", company: "Mwangi Fundis", kind: "contractor", pays: "mpesa", freq: 6 },
    { name: "John Mutua", kind: "painter", pays: "mpesa", freq: 5 },
    { name: "Peter Njoroge", kind: "painter", pays: "cash", freq: 4 },
    { name: "Kevin Ouma", kind: "painter", pays: "mpesa", freq: 4 },
    { name: "Daniel Kiprono", kind: "painter", pays: "mpesa", creditLimit: 15000, freq: 3 },
    { name: "Mary Wanjiru", kind: "home", pays: "mpesa", freq: 2 },
    { name: "Grace Muthoni", kind: "home", pays: "card", freq: 1.5 },
    { name: "Ann Atieno", kind: "home", pays: "mpesa", freq: 1.5 },
    { name: "James Karanja", kind: "home", pays: "cash", freq: 1 },
    { name: "Ruth Chebet", kind: "home", pays: "card", freq: 1 },
    { name: "Alice Njeri", kind: "home", pays: "mpesa", freq: 1 },
    { name: "Paul Kariuki", kind: "home", pays: "cash", freq: 0.8 },
  ] as DemoCustomer[],
  webBuyers: ["Irene Kendi", "Victor Mbugua", "Nancy Wambui", "Tom Kibet"],
  deliveryAreas: ["Westlands", "Kilimani", "South B", "Embakasi", "Kasarani"],
  suppliers: [
    { brands: ["Acme Paints"], name: "Acme Paints Ltd", contact: "Wanjiru (sales rep)", terms: 30, pay: "Bank transfer", invoicePrefix: "ACM", paidBy: "bank" },
    { brands: ["BuildRight"], name: "BuildRight Distributors", contact: "Otieno", terms: 30, pay: "Paybill 123456", invoicePrefix: "BLD", paidBy: "mpesa", pattern: "firstHalfPaid" },
    { brands: [], name: "City Hardware Wholesale", contact: "Rahul", terms: 14, pay: "Till 654321 or cash on delivery", invoicePrefix: "CHW", paidBy: "mpesa", pattern: "codSometimes" },
  ] as DemoSupplier[],
  /** listed but not delivering in the demo: one paid up, one no longer used */
  otherSuppliers: [
    { name: "Brite Electricals", contactName: "Mr. Shah", termsDays: 7, paymentDetails: "Cash on delivery" },
    { name: "Old Town Traders", contactName: "Njoki", termsDays: 30, active: false, notes: "Stopped buying: late deliveries" },
  ],
  /** best sellers: product name pattern → how often it sells relative to others (default 1) */
  popularity: [
    [/cement/, 10],
    [/emulsion|economy white/, 8],
    [/brush|roller|tape/, 6],
    [/nails|screws/, 5],
    [/bulb|socket|ptfe/, 4],
    [/gloss|undercoat|thinner/, 3],
    [/pipe|valve|filler/, 3],
  ] as [RegExp, number][],
  /** categories that sell more than average when nothing above matches */
  busyCategories: ["Hardware"],
  /** categories trade buyers favour */
  tradeCategories: /paint|building/i,
  /** categories with lower margins (cheaper to buy relative to price) */
  lowMarginCategories: ["Painting Tools", "Hardware"],
  /** items that never expire (no expiry date on their batches) */
  noExpiryCategories: ["Painting Tools", "Hardware", "Plumbing", "Electrical"],
  /** bulk prices go on the biggest sizes in these categories (and on tintable products) */
  bulkCategories: ["Paint", "Building Materials"],
  bulkSizes: { big: "20L", medium: "4L" },
  deals: {
    past: { name: "Tools week", badge: "TOOLS WEEK", description: "20% off brushes, rollers and tape", category: "Painting Tools", percent: 20 },
    current: { name: "Black Friday weekend", badge: "BLACK FRIDAY", description: "15% off all Acme paint and BuildRight materials", brands: ["Acme Paints", "BuildRight"], percent: 15 },
    upcoming: { name: "Festive season", badge: "FESTIVE", description: "10% off everything", percent: 10 },
  },
};
