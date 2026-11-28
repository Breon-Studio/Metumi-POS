/** Parse a pack label like "20L", "2.5kgs", "500G", '2"', "750ml" into qty + unit. */
export function parsePack(label: string): { label: string; qty: number | null; unit: string | null } {
  const raw = label.replace(/\s+/g, " ").trim();
  if (!raw || raw === "-" || raw === "—") return { label: "Each", qty: 1, unit: "each" };

  const m = raw.match(/^(\d+(?:\.\d+)?)\s*(l|ltr|litres?|ml|kgs?|g|m|ft|pcs|"|''|”)?$/i);
  if (m) {
    const qty = Number(m[1]);
    const u = (m[2] ?? "").toLowerCase();
    const unit =
      u.startsWith("l") ? "L" :
      u === "ml" ? "ml" :
      u.startsWith("kg") ? "kg" :
      u === "g" ? "g" :
      u === "m" ? "m" :
      u === "ft" ? "ft" :
      u === "pcs" ? "pcs" :
      u === '"' || u === "''" || u === "”" ? "in" : null;
    const pretty =
      unit === "L" ? `${qty}L` :
      unit === "kg" ? `${qty}kg` :
      unit === "g" ? `${qty}g` :
      unit === "ml" ? `${qty}ml` :
      unit === "in" ? `${qty}"` :
      unit ? `${qty}${unit}` : raw;
    return { label: pretty, qty, unit };
  }
  if (/^met(er|re)$/i.test(raw)) return { label: "Per metre", qty: 1, unit: "m" };
  if (/^ft$/i.test(raw)) return { label: "Per foot", qty: 1, unit: "ft" };
  return { label: raw, qty: null, unit: null };
}

/** Litres in a pack, for sorting and coverage maths. */
export function litres(qty: number | null, unit: string | null): number | null {
  if (qty == null) return null;
  if (unit === "L") return qty;
  if (unit === "ml") return qty / 1000;
  return null;
}

export function kes(n: number): string {
  return "KES " + Math.round(n).toLocaleString("en-KE");
}
