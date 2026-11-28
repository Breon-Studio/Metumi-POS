/**
 * Seeds the stock system from the website's live catalogue export and the
 * Crown / DuraCoat colour charts.
 *
 *   npm run db:seed            # refuses if products already exist
 *   npm run db:seed -- --reset # wipes catalogue, stock and sales first (dev only)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db, pool, schema as s } from "../src/db";
import { parsePack } from "../src/lib/units";
import { hashSecret, randomToken } from "../src/lib/auth-crypto";
import { TINT_SETUP, MULTI_BASES, BRANDS } from "../brand/seed/config";
import { BRAND } from "../brand/brand";

type WebProduct = {
  id: string;
  name: string;
  brand: string;
  category: string;
  description: string;
  image: string | null;
  featured: boolean;
  variants: { size: string; price: number }[];
};

const dataDir = path.join(__dirname, "..", "brand", "seed");
const catalogue = JSON.parse(readFileSync(path.join(dataDir, "catalogue.json"), "utf8")) as {
  categories: string[];
  products: WebProduct[];
};
const colourRows = JSON.parse(readFileSync(path.join(dataDir, "colours.json"), "utf8")) as {
  chart: string;
  family: string;
  name: string;
  code: string;
  hex: string;
}[];

const BASE_CODE: Record<string, string> = {
  "Brilliant White": "BW",
  Pastel: "PB",
  Accent: "AB",
  Deep: "DB",
  Clear: "CB",
  White: "WH",
};

function skuSizeCode(label: string) {
  return label.toUpperCase().replace(/"/g, "IN").replace(/[^A-Z0-9.]+/g, "").replace(/\./g, "P") || "EA";
}

/** Collapse "20L - Brilliant White" / "20L - Tinted" pairs into one SKU with a tint fee. */
function normaliseVariants(p: WebProduct) {
  const out = new Map<string, { label: string; qty: number | null; unit: string | null; price: number; tinted?: number }>();
  const seen = new Map<string, number>();
  for (const v of p.variants) {
    const [sizePart, kind] = v.size.split(/\s+-\s+/);
    const pack = parsePack(sizePart);
    let key = pack.label;
    if (!kind) {
      // duplicate labels (e.g. two "—" variants at different prices) get a suffix
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (n > 1) key = `${pack.label} #${n}`;
    }
    const cur = out.get(key) ?? { ...pack, label: key, price: v.price };
    if (kind && /tint/i.test(kind)) cur.tinted = v.price;
    else cur.price = v.price;
    out.set(key, cur);
  }
  return [...out.values()];
}

async function main() {
  const reset = process.argv.includes("--reset");
  const [{ count }] = (await db.execute(sql`select count(*)::int as count from products`)).rows as { count: number }[];
  if (count > 0 && !reset) {
    console.log(`Database already has ${count} products. Re-run with --reset to wipe and reseed (dev only).`);
    return;
  }
  if (reset) {
    if (process.env.NODE_ENV === "production") throw new Error("--reset refused in production");
    await db.execute(sql`truncate sale_lines, payments, sales, stock_movements, stock_levels, goods_receipts,
      colour_base_rules, skus, product_bases, products, colours, colour_charts, brands, categories,
      terminals, sessions, users, locations, counters, mpesa_events, api_keys, suppliers restart identity cascade`);
  }

  await db.transaction(async (tx) => {
    // Locations & terminals
    const [main] = await tx
      .insert(s.locations)
      .values({ code: BRAND.mainLocation.code, name: BRAND.mainLocation.name, isWebFulfilment: true })
      .returning();
    await tx.insert(s.locations).values({ code: "BR2", name: "Second branch", active: false });
    await tx.insert(s.terminals).values({ code: "T1", name: "Main till", locationId: main.id });

    // Charts & colours
    const charts = Object.entries(BRAND.charts).map(([id, name]) => ({ id, name }));
    if (charts.length) await tx.insert(s.colourCharts).values(charts);
    for (let i = 0; i < colourRows.length; i += 1000) {
      await tx
        .insert(s.colours)
        .values(
          colourRows.slice(i, i + 1000).map((c) => ({
            chartId: c.chart,
            code: c.code,
            name: c.name,
            hex: c.hex.toUpperCase(),
            family: c.family,
          })),
        )
        .onConflictDoNothing();
    }

    // Brands & categories
    const brandIds = new Map<string, number>();
    for (const name of new Set(catalogue.products.map((p) => p.brand))) {
      const cfg = BRANDS[name] ?? { prefix: "GEN" };
      const [b] = await tx
        .insert(s.brands)
        .values({ name, displayName: cfg.display ?? null, chartId: cfg.chart ?? null })
        .returning();
      brandIds.set(name, b.id);
    }
    const catIds = new Map<string, number>();
    for (const [i, name] of catalogue.categories.entries()) {
      const [c] = await tx.insert(s.categories).values({ name, sortOrder: i }).returning();
      catIds.set(name, c.id);
    }

    // Products, bases, SKUs
    let skuCount = 0;
    for (const p of catalogue.products) {
      const setup = TINT_SETUP[p.id];
      const [prod] = await tx
        .insert(s.products)
        .values({
          webId: p.id,
          name: p.name.trim(),
          brandId: brandIds.get(p.brand),
          categoryId: catIds.get(p.category),
          description: p.description ?? "",
          image: p.image,
          featured: !!p.featured,
          tintMode: setup ? (setup.mode === "fixed" ? "fixed" : "tint") : "none",
          fixedColours: setup?.mode === "fixed" ? setup.colours : null,
        })
        .returning();

      const prefix = BRANDS[p.brand]?.prefix ?? "GEN";
      const variants = normaliseVariants(p);
      const bases: { id: number | null; name: string | null }[] = [];
      if (setup?.mode === "multi") {
        for (const [i, name] of (setup.bases ?? MULTI_BASES).entries()) {
          const [b] = await tx
            .insert(s.productBases)
            .values({ productId: prod.id, name, tier: i + 1, sellUntinted: i === 0 })
            .returning();
          bases.push({ id: b.id, name });
        }
      } else if (setup?.mode === "single") {
        const [b] = await tx
          .insert(s.productBases)
          .values({ productId: prod.id, name: setup.base ?? "Brilliant White", tier: 1, sellUntinted: true })
          .returning();
        bases.push({ id: b.id, name: b.name });
      } else {
        bases.push({ id: null, name: null });
      }

      let sort = 0;
      for (const base of bases) {
        for (const v of variants) {
          let tintFee = 0;
          if (setup?.mode === "single") {
            if (v.tinted != null) tintFee = v.tinted - v.price;
            else if (typeof setup.tintFee === "number") tintFee = setup.tintFee;
            else if (setup.tintFee) tintFee = setup.tintFee[v.label] ?? 0;
          }
          const baseCode = base.name ? `-${BASE_CODE[base.name] ?? base.name.slice(0, 2).toUpperCase()}` : "";
          await tx.insert(s.skus).values({
            productId: prod.id,
            baseId: base.id,
            label: v.label,
            packQty: v.qty,
            packUnit: v.unit,
            code: `${prefix}-${p.id.toUpperCase()}${baseCode}-${skuSizeCode(v.label)}`,
            price: v.price,
            tintFee,
            allowFraction: v.unit === "m" || v.unit === "ft",
            sortOrder: sort++,
          });
          skuCount++;
        }
      }
    }

    // Users
    const adminPassword = process.env.SEED_ADMIN_PASSWORD || randomToken(9);
    await tx.insert(s.users).values({
      name: "Administrator",
      username: "admin",
      role: "admin",
      passwordHash: hashSecret(adminPassword),
      pinHash: hashSecret("0000"),
    });
    await tx.insert(s.users).values({
      name: "Cashier",
      username: "cashier",
      role: "cashier",
      pinHash: hashSecret("1234"),
    });

    console.log(`Seeded ${catalogue.products.length} products, ${skuCount} SKUs, ${colourRows.length} colours.`);
    console.log(
      process.env.SEED_ADMIN_PASSWORD
        ? "Admin login: admin / (SEED_ADMIN_PASSWORD)   (POS PIN 0000)"
        : `Admin login: admin / ${adminPassword}   (POS PIN 0000)`,
    );
    console.log(`Cashier POS PIN: 1234   ← change both before go-live`);
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
