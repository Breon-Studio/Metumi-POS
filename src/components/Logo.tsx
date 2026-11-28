/** The business logo (brand/logo.png, copied to /public by `npm run brand`), the same file the website uses. */
import { BRAND } from "@brand/brand";
export function Logo({ className = "h-10" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- static brand asset; must also render offline from the SW cache
  return <img src="/logo.png" alt={BRAND.name} className={`w-auto rounded-sm ${className}`} width={1262} height={525} />;
}
