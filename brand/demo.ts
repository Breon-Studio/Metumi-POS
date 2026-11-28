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
  /** brands (as shown, e.g. "DuraCoat") this supplier delivers; empty = everything else */
  brands: string[];
  name: string;
  contact: string;
  terms: number;
  pay: string;
  invoicePrefix: string;
  /** how they get paid: bank or M-Pesa on time; "firstHalfPaid" leaves the oldest invoice half paid (overdue); "codSometimes" pays half the deliveries in cash */
  paidBy: "bank" | "mpesa";
  pattern?: "firstHalfPaid" | "codSometimes";
};

export const DEMO = {
  customers: [
    { name: "Joseph Kamau", company: "Kamau Builders", kind: "contractor", pays: "credit", creditLimit: 150000, freq: 9 },
    { name: "Esther Wanjiku", company: "Wanjiku Interiors", kind: "contractor", pays: "credit", creditLimit: 80000, freq: 7 },
    { name: "Brian Otieno", company: "Otieno & Sons Construction", kind: "contractor", pays: "credit", creditLimit: 60000, freq: 6 },
    { name: "Samuel Kiptoo", company: "Rift Valley Contractors", kind: "contractor", pays: "credit", creditLimit: 50000, freq: 5 },
    { name: "Faith Achieng", company: "Hilltop Apartments", kind: "contractor", pays: "credit", creditLimit: 40000, freq: 2, neverRepays: true, openingBalance: 18500 },
    { name: "David Mwangi", company: "Mwangi Painters", kind: "contractor", pays: "mpesa", freq: 6 },
    { name: "John Mutua", kind: "painter", pays: "mpesa", freq: 5 },
    { name: "Peter Njoroge", kind: "painter", pays: "cash", freq: 4 },
    { name: "Kevin Ouma", kind: "painter", pays: "mpesa", freq: 4 },
    { name: "Moses Wekesa", kind: "painter", pays: "cash", freq: 3 },
    { name: "Daniel Kiprono", kind: "painter", pays: "mpesa", creditLimit: 15000, freq: 3 },
    { name: "Mary Wanjiru", kind: "home", pays: "mpesa", freq: 2 },
    { name: "Grace Muthoni", kind: "home", pays: "card", freq: 1.5 },
    { name: "Ann Atieno", kind: "home", pays: "mpesa", freq: 1.5 },
    { name: "Lucy Nyambura", kind: "home", pays: "mpesa", freq: 1 },
    { name: "James Karanja", kind: "home", pays: "cash", freq: 1 },
    { name: "Francis Odhiambo", kind: "home", pays: "mpesa", freq: 1 },
    { name: "Ruth Chebet", kind: "home", pays: "card", freq: 1 },
    { name: "Alice Njeri", kind: "home", pays: "mpesa", freq: 1 },
    { name: "Mercy Akinyi", kind: "home", pays: "mpesa", freq: 0.8 },
    { name: "Paul Kariuki", kind: "home", pays: "cash", freq: 0.8 },
    { name: "Stephen Maina", kind: "home", pays: "mpesa", freq: 0.8 },
    { name: "Catherine Wairimu", kind: "home", pays: "card", freq: 0.6 },
    { name: "Dennis Omondi", kind: "home", pays: "mpesa", freq: 0.6 },
  ] as DemoCustomer[],
  webBuyers: ["Irene Kendi", "Victor Mbugua", "Nancy Wambui", "Tom Kibet", "Joyce Nduta", "Eric Onyango"],
  deliveryAreas: ["Thindigua, Kiambu Road", "Ridgeways, Nairobi", "Ruaka, Kiambu", "Kahawa Sukari", "Runda Estate", "Muthaiga North"],
  suppliers: [
    { brands: ["Crown"], name: "Crown Paints Kenya PLC", contact: "Wanjiru (sales rep)", terms: 30, pay: "Bank transfer: Equity Bank, Crown Paints Kenya PLC", invoicePrefix: "CPK", paidBy: "bank" },
    { brands: ["DuraCoat"], name: "Basco Products (K) Ltd", contact: "Otieno (area sales)", terms: 30, pay: "Paybill 222111, account METUMI", invoicePrefix: "BAS", paidBy: "mpesa", pattern: "firstHalfPaid" },
    { brands: [], name: "Nairobi Hardware Supplies", contact: "Rahul", terms: 14, pay: "Till 556677 or cash on delivery", invoicePrefix: "NHS", paidBy: "mpesa", pattern: "codSometimes" },
  ] as DemoSupplier[],
  /** listed but not delivering in the demo: one paid up, one no longer used */
  otherSuppliers: [
    { name: "Gokul Fillers & Adhesives", contactName: "Mr. Patel", termsDays: 7, paymentDetails: "Cash on delivery" },
    { name: "Thika Road Paint Wholesalers", contactName: "Njoki", termsDays: 30, active: false, notes: "Stopped buying: late deliveries" },
  ],
  /** best sellers: product name pattern → how often it sells relative to others (default 1) */
  popularity: [
    [/covermatt/, 10],
    [/vinyl silk|silk vinyl/, 8],
    [/vinyl matt/, 7],
    [/superfast/, 6],
    [/brush/, 6],
    [/roller|masking/, 5],
    [/silicon|ultraguard|rainshield/, 4],
    [/gloss|glow|eggshell/, 4],
    [/thinner|spirit|turpentine/, 4],
    [/undercoat|sealer|primer/, 3],
    [/skimcoat|walplast|filler|ruff/, 3],
    [/varnish|sanding|timberex/, 2],
  ] as [RegExp, number][],
  /** categories that sell more than average when nothing above matches */
  busyCategories: ["Accessories & Tools"],
  /** categories trade buyers favour */
  tradeCategories: /emulsion|exterior/i,
  /** categories with lower margins (cheaper to buy relative to price) */
  lowMarginCategories: ["Accessories & Tools", "Adhesives & Grouts"],
  /** items that never expire (no expiry date on their batches) */
  noExpiryCategories: ["Accessories & Tools"],
  /** bulk prices go on the biggest sizes in these categories (and on tintable products) */
  bulkCategories: ["Interior Emulsion", "Exterior Paint"],
  bulkSizes: { big: "20L", medium: "4L" },
  deals: {
    /** a past week-long promotion on one category */
    past: { name: "Brush & roller week", badge: "TOOLS WEEK", description: "20% off brushes, rollers and trays", category: "Accessories & Tools", percent: 20 },
    /** running now: % off these brands (catalogue brand names) */
    current: { name: "Black Friday weekend", badge: "BLACK FRIDAY", description: "15% off all Crown and DuraCoat paint, in store and online", brands: ["Crown", "Basco"], percent: 15 },
    upcoming: { name: "Festive season", badge: "FESTIVE", description: "10% off everything", percent: 10 },
  },
};
