import {
  pgTable,
  pgEnum,
  serial,
  integer,
  text,
  boolean,
  numeric,
  timestamp,
  jsonb,
  uuid,
  date,
  uniqueIndex,
  unique,
  index,
  primaryKey,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/** What KRA eTIMS returns when it signs an invoice (stored on the sale, printed on the receipt). */
export type EtimsSignature = {
  invoiceNo: number;
  receiptNo: number;
  totalReceiptNo: number;
  internalData: string;
  signature: string;
  cuId: string;
  mrcNo?: string;
  signedAt: string;
  qrUrl: string;
  mode: "test" | "live";
};

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const roleEnum = pgEnum("role", ["admin", "manager", "cashier"]);

/**
 * How a product handles colour:
 *  - none:  no colour choice (thinners, tools, fillers)
 *  - fixed: a short list of ready-mixed colours, each its own SKU or a label (road paint yellow/white)
 *  - tint:  machine-tinted from one or more tint bases to a chart code
 */
export const tintModeEnum = pgEnum("tint_mode", ["none", "fixed", "tint"]);

export const movementReasonEnum = pgEnum("movement_reason", [
  "opening",
  "receive",
  "sale",
  "sale_void",
  "web_order",
  "web_order_cancel",
  "adjustment",
  "count",
  "transfer_in",
  "transfer_out",
  "return",
  "damage",
  "expired",
]);

export const saleChannelEnum = pgEnum("sale_channel", ["pos", "web"]);

export const saleStatusEnum = pgEnum("sale_status", [
  "completed", // paid in full, stock deducted
  "pending_payment", // POS sale waiting on M-Pesa
  "open", // web order received, stock reserved, not yet paid/confirmed
  "confirmed", // web order confirmed by staff
  "fulfilled", // web order collected/delivered
  "cancelled",
  "voided",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "cash",
  "credit", // put on the customer's account; tracked in customer_ledger
  "mpesa_stk", // STK push initiated from the POS
  "mpesa_manual", // customer paid till/paybill; cashier typed the M-Pesa code
  "card", // external PDQ terminal; cashier typed auth/reference
]);

/** charge = credit sale (customer owes more); payment = repayment; adjustment = correction or void (either sign) */
export const ledgerKindEnum = pgEnum("ledger_kind", ["charge", "payment", "adjustment"]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "confirmed",
  "failed",
  "cancelled",
]);

/* ------------------------------------------------------------------ */
/* People & places                                                     */
/* ------------------------------------------------------------------ */

export const locations = pgTable("locations", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // e.g. THD
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  /** the location whose stock is published to the website */
  isWebFulfilment: boolean("is_web_fulfilment").notNull().default(false),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  username: text("username").notNull().unique(),
  role: roleEnum("role").notNull().default("cashier"),
  /** scrypt hash of password (back office) */
  passwordHash: text("password_hash"),
  /** scrypt hash of a 4–6 digit PIN (POS quick login) */
  pinHash: text("pin_hash"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // random token (sha256 stored)
  userId: integer("user_id").notNull().references(() => users.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** POS devices. Each terminal numbers its own receipts so it can sell offline. */
export const terminals = pgTable("terminals", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // e.g. T1
  name: text("name").notNull(),
  locationId: integer("location_id").notNull().references(() => locations.id),
  /** sha256 of the device key stored in the till's cookie; PIN login only works on registered tills */
  deviceKeyHash: text("device_key_hash"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
});

export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  prefix: text("prefix").notNull(),
  scopes: text("scopes").array().notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

export const colourCharts = pgTable("colour_charts", {
  id: text("id").primaryKey(), // 'crown' | 'duracoat'
  name: text("name").notNull(),
});

export const brands = pgTable("brands", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  /** name the website shows (e.g. Basco → "Basco / DuraCoat") */
  displayName: text("display_name"),
  /** which colour chart this brand's tintable products use */
  chartId: text("chart_id").references(() => colourCharts.id),
});

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    /** id used by the existing website (p0, p1 …) so links keep working */
    webId: text("web_id").unique(),
    name: text("name").notNull(),
    brandId: integer("brand_id").references(() => brands.id),
    categoryId: integer("category_id").references(() => categories.id),
    description: text("description").notNull().default(""),
    image: text("image"),
    tintMode: tintModeEnum("tint_mode").notNull().default("none"),
    /** override the brand's chart (e.g. a Crown product tinted to the DuraCoat chart) */
    chartId: text("chart_id").references(() => colourCharts.id),
    /** for tintMode=fixed: [{name, code?, hex}] */
    fixedColours: jsonb("fixed_colours").$type<{ name: string; code?: string; hex: string }[]>(),
    featured: boolean("featured").notNull().default(false),
    webVisible: boolean("web_visible").notNull().default(true),
    /**
     * KRA eTIMS tax type: A = exempt, B = 16% VAT, C = zero-rated, D = non-VAT, E = 8% VAT.
     * Paint and hardware are standard-rated (B).
     */
    taxType: text("tax_type").notNull().default("B"),
    /** KRA eTIMS item classification code (UNSPSC-based). Null = use the category default. */
    etimsClassCode: text("etims_class_code"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("products_brand_idx").on(t.brandId), index("products_category_idx").on(t.categoryId)],
);

/**
 * Tint bases a product is made in. Names follow the manufacturer's tiers so a
 * colour rule like "AP156-5 → Deep" resolves to this product's Deep base.
 * A product with tintMode=tint and a single base (e.g. Covermatt: Brilliant White)
 * tints every colour from that base.
 */
export const productBases = pgTable(
  "product_bases",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // Brilliant White | Pastel | Accent | Deep | Clear …
    /** 1 = lightest. Used to pick the nearest available base and for "upgrade base" hints */
    tier: integer("tier").notNull().default(1),
    /** sellable untinted (e.g. Brilliant White) */
    sellUntinted: boolean("sell_untinted").notNull().default(true),
  },
  (t) => [uniqueIndex("product_bases_uq").on(t.productId, t.name)],
);

/**
 * A stock-keeping unit: product × base × pack (or product × variant for tools).
 * Stock is held per SKU per location.
 */
export const skus = pgTable(
  "skus",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    baseId: integer("base_id").references(() => productBases.id),
    /** what the customer sees: "20L", '2"', "Roll", "Steel" */
    label: text("label").notNull(),
    /** pack quantity and unit, for litre maths and sorting (20, 'L') */
    packQty: numeric("pack_qty", { mode: "number" }),
    packUnit: text("pack_unit"), // L | ml | kg | g | pcs | m | ft | each
    code: text("code").notNull().unique(), // internal SKU code, e.g. CRN-SVE-DEEP-20L
    barcode: text("barcode").unique(),
    /** selling price, KES, VAT inclusive, whole shillings */
    price: integer("price").notNull(),
    /** extra charged when tinted (e.g. Covermatt +200). 0 when base price already includes tinting */
    tintFee: integer("tint_fee").notNull().default(0),
    /** last landed cost per unit, KES */
    cost: integer("cost"),
    reorderLevel: numeric("reorder_level", { mode: "number" }).notNull().default(0),
    /**
     * Break-bulk: this SKU's stock is drawn from another SKU.
     * e.g. "Polythene per metre" draws 1/50 of "Polythene roll" (stockFactor = 0.02).
     */
    stockFromSkuId: integer("stock_from_sku_id").references((): AnyPgColumn => skus.id),
    stockFactor: numeric("stock_factor", { mode: "number" }).notNull().default(1),
    /** whether fractional quantities can be sold (metres, kg) */
    allowFraction: boolean("allow_fraction").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    webVisible: boolean("web_visible").notNull().default(true),
    /** item code registered with KRA eTIMS (set the first time this SKU is sold) */
    etimsItemCode: text("etims_item_code").unique(),
    etimsRegisteredAt: timestamp("etims_registered_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("skus_product_idx").on(t.productId)],
);

/**
 * Bulk prices: buy at least `minQty` of a SKU in one sale and every unit is charged `price`.
 * Quantities of the same SKU are added up across the sale (two colours of the same 20L Deep base count together).
 */
export const skuPriceTiers = pgTable(
  "sku_price_tiers",
  {
    id: serial("id").primaryKey(),
    skuId: integer("sku_id")
      .notNull()
      .references(() => skus.id, { onDelete: "cascade" }),
    minQty: numeric("min_qty", { mode: "number" }).notNull(),
    /** unit price, KES, VAT inclusive (tint fee is still added on top) */
    price: integer("price").notNull(),
  },
  (t) => [uniqueIndex("sku_price_tiers_uq").on(t.skuId, t.minQty)],
);

/**
 * Promotions (Black Friday, clearance, contractor week…). Run in the shop, on the website, or both,
 * between two times. The best price for the customer wins: a deal never stacks with a bulk price or another deal.
 */
export const deals = pgTable(
  "deals",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    /** short tag shown on the till, receipts and website, e.g. "BLACK FRIDAY" */
    badge: text("badge"),
    description: text("description").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    inStore: boolean("in_store").notNull().default(true),
    onWeb: boolean("on_web").notNull().default(true),
    /** percent = % off · amount = KES off each unit · price = fixed unit price (single SKUs only) */
    kind: text("kind").$type<"percent" | "amount" | "price">().notNull(),
    value: integer("value").notNull(),
    /** applies when at least this many of the SKU are bought in one sale */
    minQty: numeric("min_qty", { mode: "number" }).notNull().default(1),
    /** all | brands | categories | products | skus */
    scope: text("scope").$type<"all" | "brands" | "categories" | "products" | "skus">().notNull().default("all"),
    targetIds: jsonb("target_ids").$type<number[]>().notNull().default([]),
    /** false = paused */
    active: boolean("active").notNull().default(true),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("deals_window_idx").on(t.startsAt, t.endsAt)],
);

export const colours = pgTable(
  "colours",
  {
    id: serial("id").primaryKey(),
    chartId: text("chart_id")
      .notNull()
      .references(() => colourCharts.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    hex: text("hex").notNull(),
    family: text("family"),
  },
  (t) => [uniqueIndex("colours_chart_code_uq").on(t.chartId, t.code), index("colours_name_idx").on(t.name)],
);

/**
 * Which base a colour must be tinted from.
 *  productId NULL  → default for every product on that chart
 *  productId set   → override for one product line
 * baseName matches product_bases.name. formula is the colorant recipe from the
 * tinting machine export, kept so touch-up tins can be repeated exactly.
 */
export const colourBaseRules = pgTable(
  "colour_base_rules",
  {
    id: serial("id").primaryKey(),
    colourId: integer("colour_id")
      .notNull()
      .references(() => colours.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }),
    baseName: text("base_name").notNull(),
    formula: jsonb("formula").$type<{ colorant: string; amount: number; unit?: string }[]>(),
    source: text("source").notNull().default("manual"), // machine_import | manual
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("colour_base_rules_uq").on(t.colourId, t.productId).nullsNotDistinct()],
);

/* ------------------------------------------------------------------ */
/* Stock                                                               */
/* ------------------------------------------------------------------ */

export const stockLevels = pgTable(
  "stock_levels",
  {
    skuId: integer("sku_id")
      .notNull()
      .references(() => skus.id, { onDelete: "cascade" }),
    locationId: integer("location_id")
      .notNull()
      .references(() => locations.id),
    qty: numeric("qty", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.skuId, t.locationId] })],
);

/** Append-only ledger. stock_levels is always the sum of this table. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: serial("id").primaryKey(),
    skuId: integer("sku_id")
      .notNull()
      .references(() => skus.id),
    locationId: integer("location_id")
      .notNull()
      .references(() => locations.id),
    qtyDelta: numeric("qty_delta", { mode: "number" }).notNull(),
    qtyAfter: numeric("qty_after", { mode: "number" }).notNull(),
    reason: movementReasonEnum("reason").notNull(),
    saleId: uuid("sale_id"),
    receiptId: integer("receipt_id"),
    unitCost: integer("unit_cost"),
    note: text("note"),
    userId: integer("user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stock_movements_sku_idx").on(t.skuId, t.locationId), index("stock_movements_sale_idx").on(t.saleId)],
);

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  /** how to pay them: paybill / till / bank account details */
  paymentDetails: text("payment_details"),
  /** days of credit they give; invoices are overdue after this */
  termsDays: integer("terms_days").notNull().default(30),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const goodsReceipts = pgTable("goods_receipts", {
  id: serial("id").primaryKey(),
  supplierId: integer("supplier_id").references(() => suppliers.id),
  locationId: integer("location_id")
    .notNull()
    .references(() => locations.id),
  reference: text("reference"), // supplier invoice / delivery note no.
  note: text("note"),
  /** value of the delivery at buying price (KES) */
  total: integer("total").notNull().default(0),
  /** when the supplier expects payment (receipt date + their terms) */
  dueDate: timestamp("due_date", { withTimezone: true }),
  userId: integer("user_id").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** invoice = delivery we owe for; payment = money we paid; adjustment = credit note / correction */
/* ------------------------------------------------------------------ */
/* Batches (shelf life) and stock takes                                */
/* ------------------------------------------------------------------ */

/**
 * A batch is one lot of a SKU on the shelf: a delivery (with the manufacturer's batch number and
 * expiry date when known), or stock found at a count. Stock going out is taken from the batch that
 * expires first (FEFO), so every batch knows how much was sold, written off and is left.
 * stock_levels stays the total; batches are the detail under it.
 */
export const stockBatches = pgTable(
  "stock_batches",
  {
    id: serial("id").primaryKey(),
    skuId: integer("sku_id")
      .notNull()
      .references(() => skus.id),
    locationId: integer("location_id")
      .notNull()
      .references(() => locations.id),
    /** manufacturer's batch / lot number printed on the tin */
    batchNo: text("batch_no"),
    expiresOn: date("expires_on", { mode: "string" }),
    /** receive | count | opening | return | adjustment */
    source: text("source").notNull(),
    receiptId: integer("receipt_id").references(() => goodsReceipts.id),
    unitCost: integer("unit_cost"),
    qtyIn: numeric("qty_in", { mode: "number" }).notNull(),
    qtyLeft: numeric("qty_left", { mode: "number" }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
  },
  (t) => [index("stock_batches_sku_idx").on(t.skuId, t.locationId), index("stock_batches_expiry_idx").on(t.expiresOn)],
);

/** Every quantity that went into or out of a batch, tied to the stock movement (and sale) behind it. */
export const batchMovements = pgTable(
  "batch_movements",
  {
    id: serial("id").primaryKey(),
    batchId: integer("batch_id")
      .notNull()
      .references(() => stockBatches.id, { onDelete: "cascade" }),
    movementId: integer("movement_id").references(() => stockMovements.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "set null" }),
    reason: movementReasonEnum("reason").notNull(),
    qtyDelta: numeric("qty_delta", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("batch_movements_batch_idx").on(t.batchId), index("batch_movements_sale_idx").on(t.saleId)],
);

/**
 * A stock take (monthly count). Expected quantities are snapshotted when it starts; each count is
 * compared with what the system expected at the moment it was counted, so the shop can keep trading.
 */
export const stockTakes = pgTable("stock_takes", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  locationId: integer("location_id")
    .notNull()
    .references(() => locations.id),
  /** counting | posted | cancelled */
  status: text("status").notNull().default("counting"),
  /** category ids counted; empty = everything */
  categoryIds: jsonb("category_ids").$type<number[]>().notNull().default([]),
  /** hide expected quantities from counters */
  blind: boolean("blind").notNull().default(true),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  startedBy: integer("started_by").references(() => users.id),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  postedBy: integer("posted_by").references(() => users.id),
  note: text("note"),
});

export const stockTakeLines = pgTable(
  "stock_take_lines",
  {
    id: serial("id").primaryKey(),
    takeId: integer("take_id")
      .notNull()
      .references(() => stockTakes.id, { onDelete: "cascade" }),
    skuId: integer("sku_id")
      .notNull()
      .references(() => skus.id),
    /** system quantity when the stock take started */
    snapshotQty: numeric("snapshot_qty", { mode: "number" }).notNull(),
    unitCost: integer("unit_cost"),
    countedQty: numeric("counted_qty", { mode: "number" }),
    countedAt: timestamp("counted_at", { withTimezone: true }),
    countedBy: integer("counted_by").references(() => users.id),
    /** what the system expected at countedAt (snapshot + sales/receipts since the start), set when posted */
    expectedQty: numeric("expected_qty", { mode: "number" }),
    /** counted − expected, posted as a 'count' movement */
    varianceQty: numeric("variance_qty", { mode: "number" }),
    note: text("note"),
  },
  (t) => [uniqueIndex("stock_take_lines_uq").on(t.takeId, t.skuId)],
);

export const supplierLedgerKindEnum = pgEnum("supplier_ledger_kind", ["invoice", "payment", "adjustment"]);

/** Append-only payables ledger. What the business owes a supplier is the sum of amount. */
export const supplierLedger = pgTable(
  "supplier_ledger",
  {
    id: serial("id").primaryKey(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    kind: supplierLedgerKindEnum("kind").notNull(),
    /** + owes the supplier more, − owes less */
    amount: integer("amount").notNull(),
    receiptId: integer("receipt_id").references(() => goodsReceipts.id),
    /** bank | mpesa | cash | cheque (payments) */
    method: text("method"),
    reference: text("reference"),
    dueDate: timestamp("due_date", { withTimezone: true }),
    note: text("note"),
    userId: integer("user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("supplier_ledger_supplier_idx").on(t.supplierId)],
);

/* ------------------------------------------------------------------ */
/* Customers & credit                                                  */
/* ------------------------------------------------------------------ */

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    /** normalised 2547XXXXXXXX / 2541XXXXXXXX when it is a Kenyan mobile, else as typed */
    phone: text("phone").unique(),
    email: text("email"),
    company: text("company"),
    /** customer's KRA PIN, printed on their eTIMS tax invoice so they can claim input VAT */
    kraPin: text("kra_pin"),
    notes: text("notes"),
    /** last payment method the customer used: cash | mpesa | card | credit */
    preferredMethod: text("preferred_method"),
    /** number to send M-Pesa prompts to (often the same as phone) */
    mpesaPhone: text("mpesa_phone"),
    creditAllowed: boolean("credit_allowed").notNull().default(false),
    /** KES; 0 = no limit set (credit still needs creditAllowed) */
    creditLimit: integer("credit_limit").notNull().default(0),
    lastPurchaseAt: timestamp("last_purchase_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customers_name_idx").on(t.name)],
);

/** Append-only credit ledger. A customer's balance (what they owe) is the sum of amount. */
export const customerLedger = pgTable(
  "customer_ledger",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    kind: ledgerKindEnum("kind").notNull(),
    /** + increases what the customer owes, − reduces it */
    amount: integer("amount").notNull(),
    saleId: uuid("sale_id"),
    /** how a repayment was made: cash | mpesa | card */
    method: text("method"),
    reference: text("reference"),
    note: text("note"),
    userId: integer("user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_ledger_customer_idx").on(t.customerId), index("customer_ledger_sale_idx").on(t.saleId)],
);

/* ------------------------------------------------------------------ */
/* Sales (POS + web orders)                                            */
/* ------------------------------------------------------------------ */

export const sales = pgTable(
  "sales",
  {
    /** generated on the device so offline sales can be retried safely */
    id: uuid("id").primaryKey(),
    number: text("number").notNull().unique(), // T1-000123 or WEB-000045
    channel: saleChannelEnum("channel").notNull(),
    status: saleStatusEnum("status").notNull(),
    locationId: integer("location_id")
      .notNull()
      .references(() => locations.id),
    terminalId: integer("terminal_id").references(() => terminals.id),
    cashierId: integer("cashier_id").references(() => users.id),
    customerId: integer("customer_id").references(() => customers.id),
    customerName: text("customer_name"),
    customerPhone: text("customer_phone"),
    customerEmail: text("customer_email"),
    deliveryAddress: text("delivery_address"),
    note: text("note"),
    subtotal: integer("subtotal").notNull(),
    discount: integer("discount").notNull().default(0),
    total: integer("total").notNull(),
    paid: integer("paid").notNull().default(0),
    /** when it happened on the till (may be earlier than createdAt if it was offline) */
    soldAt: timestamp("sold_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** set when a sale synced from an offline till pushed stock below zero */
    stockWarning: boolean("stock_warning").notNull().default(false),
    /** KRA eTIMS: off | pending | signed | failed */
    etimsStatus: text("etims_status").notNull().default("off"),
    /** the business's sequential invoice number sent to eTIMS (invcNo) */
    etimsInvoiceNo: integer("etims_invoice_no").unique(),
    /** what KRA returned: receipt no., internal data, signature, control unit id, time, QR link */
    etimsData: jsonb("etims_data").$type<EtimsSignature>(),
    /** credit note issued when a signed sale is voided */
    etimsRefund: jsonb("etims_refund").$type<EtimsSignature>(),
    etimsError: text("etims_error"),
    etimsAttempts: integer("etims_attempts").notNull().default(0),
    /** when and by whom the sale was voided / the web order cancelled (for the credit-note side of tax reports) */
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: integer("voided_by").references(() => users.id),
  },
  (t) => [index("sales_sold_at_idx").on(t.soldAt), index("sales_status_idx").on(t.status)],
);

export const saleLines = pgTable(
  "sale_lines",
  {
    id: serial("id").primaryKey(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    skuId: integer("sku_id")
      .notNull()
      .references(() => skus.id),
    /** snapshot so receipts never change when the catalogue does */
    description: text("description").notNull(),
    qty: numeric("qty", { mode: "number" }).notNull(),
    unitPrice: integer("unit_price").notNull(),
    tintFee: integer("tint_fee").notNull().default(0),
    discount: integer("discount").notNull().default(0),
    lineTotal: integer("line_total").notNull(),
    /** the normal shelf price per unit before a bulk price or deal (= unitPrice when neither applied) */
    listPrice: integer("list_price"),
    /** what set unitPrice below the list price: bulk | deal */
    priceRule: text("price_rule"),
    /** snapshot for receipts and reports, e.g. "Black Friday · 20% off" or "Bulk price 5+" */
    priceNote: text("price_note"),
    dealId: integer("deal_id").references(() => deals.id),
    /** KRA tax type at the time of sale (A exempt, B 16%, C zero, D non-VAT, E 8%), so later product edits never change past VAT */
    taxType: text("tax_type"),
    /** buying price per unit at the time of sale (from skus.cost), for profit reports */
    unitCost: integer("unit_cost"),
    colourId: integer("colour_id").references(() => colours.id),
    colourChart: text("colour_chart"),
    colourCode: text("colour_code"),
    colourName: text("colour_name"),
    colourHex: text("colour_hex"),
    baseName: text("base_name"),
    formula: jsonb("formula"),
  },
  (t) => [index("sale_lines_sale_idx").on(t.saleId)],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    method: paymentMethodEnum("method").notNull(),
    status: paymentStatusEnum("status").notNull(),
    amount: integer("amount").notNull(),
    /** cash: amount handed over; change = tendered - amount */
    tendered: integer("tendered"),
    /** M-Pesa receipt (e.g. SKL3XXXX), card auth code, etc. */
    reference: text("reference"),
    phone: text("phone"),
    checkoutRequestId: text("checkout_request_id").unique(),
    meta: jsonb("meta"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [index("payments_sale_idx").on(t.saleId), index("payments_reference_idx").on(t.reference)],
);

/** Raw Daraja callbacks, kept for reconciliation and audit. */
export const mpesaEvents = pgTable("mpesa_events", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(), // stk_callback | c2b_confirmation | c2b_validation
  checkoutRequestId: text("checkout_request_id"),
  transId: text("trans_id"),
  amount: integer("amount"),
  phone: text("phone"),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Per-terminal and per-channel receipt counters. */
export const counters = pgTable("counters", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(0),
});
