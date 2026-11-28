import { and, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { Card, PageHeader, btnGhost, input, td, th } from "@/components/ui";
import { ImportForm } from "./ImportForm";
import { setRule } from "./actions";
import { suggestTier } from "@/lib/tint";
import { BRAND, chartLabel } from "@brand/brand";

export const metadata = { title: "Tint formulas" };

export default async function ColoursPage(props: PageProps<"/admin/colours">) {
  const q = String((await props.searchParams).q ?? "").trim();
  const [counts] = (
    await db.execute(sql`
      select (select count(*)::int from colours) colours,
             (select count(*)::int from colour_base_rules where product_id is null) chart_rules,
             (select count(*)::int from colour_base_rules where product_id is not null) product_rules`)
  ).rows as { colours: number; chart_rules: number; product_rules: number }[];

  const found = q
    ? await db
        .select({ c: s.colours, base: s.colourBaseRules.baseName, source: s.colourBaseRules.source })
        .from(s.colours)
        .leftJoin(s.colourBaseRules, and(eq(s.colourBaseRules.colourId, s.colours.id), isNull(s.colourBaseRules.productId)))
        .where(or(ilike(s.colours.code, `%${q}%`), ilike(s.colours.name, `%${q}%`)))
        .limit(40)
    : [];

  return (
    <>
      <PageHeader eyebrow={`${Object.values(BRAND.charts).join(" & ")} charts`} title="Tint formulas" sub={`${counts.colours} chart colours · ${counts.chart_rules} with a base set · ${counts.product_rules} product-specific rules`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Import from the tinting machine">
          <p className="mb-3 text-sm text-stone-600">
            Colours without a rule get a <b>suggested</b> base from their lightness, which the till flags for the tinter to confirm.
            Export the formula list from the tinting machine software as CSV and import it here so the till picks the correct base and prints the recipe.
          </p>
          <ImportForm />
        </Card>
        <Card title="Look up a colour">
          <form className="mb-3 flex gap-2"><input name="q" defaultValue={q} placeholder="Code or name, e.g. AP156 or Sunray" className={`${input} flex-1`} /><button className={btnGhost}>Find</button></form>
          <table className="w-full">
            <thead><tr><th className={th}>Colour</th><th className={th}>Base</th></tr></thead>
            <tbody className="divide-y">
              {found.map(({ c, base, source }) => (
                <tr key={c.id}>
                  <td className={td}><span className="mr-2 inline-block h-4 w-4 rounded border align-middle" style={{ background: c.hex }} />{chartLabel(c.chartId)} {c.code} · {c.name}</td>
                  <td className={td}>
                    <form action={setRule} className="flex items-center gap-1">
                      <input type="hidden" name="colourId" value={c.id} />
                      <select name="base" defaultValue={base ?? ""} className={`${input} py-1`}>
                        <option value="">suggest ({suggestTier(c.hex)})</option>
                        {["Brilliant White", "Pastel", "Accent", "Deep", "Clear"].map((b) => <option key={b}>{b}</option>)}
                      </select>
                      <button className="text-xs underline">set</button>
                      {source && <span className="text-xs text-stone-500">{source === "machine_import" ? "imported" : "manual"}</span>}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
