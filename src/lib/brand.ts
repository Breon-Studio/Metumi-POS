/** Brand details for the screens; the business itself is described in brand/brand.ts. */
import { BRAND } from "@brand/brand";

export { categoryColor, chartLabel } from "@brand/brand";

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? BRAND.website;

/** Product photos can live on the shop's website (e.g. /assets/images/products/p5.jpg). */
export function productImageUrl(image: string | null | undefined): string | null {
  if (!image) return null;
  if (/^https?:\/\//.test(image)) return image;
  return SITE_URL ? `${SITE_URL}${image.startsWith("/") ? "" : "/"}${image}` : image;
}
