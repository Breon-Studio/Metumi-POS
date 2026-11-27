"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getUser, isManager } from "@/server/auth";

export type ImportResult = { ok: number; skipped: string[] };

/**
 * Import colour → base rules, normally exported from the tinting machine's software.
 *
 * CSV columns (header row required; extra colorant columns optional):
 *   chart,code,base[,product][,colorant1,amount1,colorant2,amount2,…]
 * product = website product id (p5) to make the rule apply to one product only.
 */
export async function importRules(_prev: ImportResult | null, formData: FormData): Promise<ImportResult> {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  const file = formData.get("file");
  const text = file instanceof File && file.size ? await file.text() : String(formData.get("csv") ?? "");
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { ok: 0, skipped: ["No rows found"] };

  const head = lines[0].toLowerCase().split(",").map((h) => h.trim());
  const ix = (n: string) => head.indexOf(n);
  if (ix("chart") < 0 || ix("code") < 0 || ix("base") < 0) return { ok: 0, skipped: ["Header must include chart,code,base"] };

  const colours = new Map((await db.select({ id: s.colours.id, chart: s.colours.chartId, code: s.colours.code }).from(s.colours)).map((c) => [`${c.chart}|${c.code.toUpperCase()}`, c.id]));
  const products = new Map((await db.select({ id: s.products.id, webId: s.products.webId }).from(s.products)).map((p) => [p.webId ?? "", p.id]));

  let ok = 0;
  const skipped: string[] = [];
  for (const [n, line] of lines.slice(1).entries()) {
    const cols = line.split(",").map((c) => c.trim());
    const chart = cols[ix("chart")]?.toLowerCase();
    const code = cols[ix("code")]?.toUpperCase();
    const base = cols[ix("base")];
    const productRef = ix("product") >= 0 ? cols[ix("product")] : "";
    const colourId = colours.get(`${chart}|${code}`);
    if (!colourId || !base) {
      skipped.push(`row ${n + 2}: ${chart} ${code} not on chart`);
      continue;
    }
    const productId = productRef ? products.get(productRef) ?? null : null;
    if (productRef && !productId) {
      skipped.push(`row ${n + 2}: product ${productRef} not found`);
      continue;
    }
    const formula: { colorant: string; amount: number }[] = [];
    const start = Math.max(ix("chart"), ix("code"), ix("base"), ix("product")) + 1;
    for (let i = start; i + 1 < cols.length; i += 2) if (cols[i] && cols[i + 1]) formula.push({ colorant: cols[i], amount: Number(cols[i + 1]) });

    await db
      .insert(s.colourBaseRules)
      .values({ colourId, productId, baseName: base, formula: formula.length ? formula : null, source: "machine_import" })
      .onConflictDoUpdate({
        target: [s.colourBaseRules.colourId, s.colourBaseRules.productId],
        set: { baseName: base, formula: formula.length ? formula : null, source: "machine_import", updatedAt: new Date() },
      });
    ok++;
  }
  revalidatePath("/admin/colours");
  return { ok, skipped: skipped.slice(0, 50) };
}

export async function setRule(formData: FormData) {
  const u = await getUser();
  if (!u || !isManager(u)) throw new Error("Managers only");
  const colourId = Number(formData.get("colourId"));
  const base = String(formData.get("base") ?? "").trim();
  if (!base) {
    await db.delete(s.colourBaseRules).where(and(eq(s.colourBaseRules.colourId, colourId), isNull(s.colourBaseRules.productId)));
  } else {
    await db
      .insert(s.colourBaseRules)
      .values({ colourId, productId: null, baseName: base, source: "manual" })
      .onConflictDoUpdate({ target: [s.colourBaseRules.colourId, s.colourBaseRules.productId], set: { baseName: base, source: "manual", updatedAt: sql`now()` } });
  }
  revalidatePath("/admin/colours");
}
