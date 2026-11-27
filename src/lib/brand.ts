/** Brand details shared with metumipaints.com. */

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://metumipaints.com";

/** Same category colours the website uses for the dot beside the brand name. */
export const CATEGORY_COLORS: Record<string, string> = {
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
};

export const categoryColor = (c: string | null | undefined) => (c && CATEGORY_COLORS[c]) || "#7D7E7E";

/** Product photos live on the website (e.g. /assets/images/products/p5.jpg). */
export function productImageUrl(image: string | null | undefined): string | null {
  if (!image) return null;
  return /^https?:\/\//.test(image) ? image : `${SITE_URL}${image.startsWith("/") ? "" : "/"}${image}`;
}
