/** Metumi Paints Centre logo, the same file the website uses. */
export function Logo({ className = "h-10" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- static brand asset; must also render offline from the SW cache
  return <img src="/logo.png" alt="Metumi Paints Centre" className={`w-auto rounded-sm ${className}`} width={1262} height={525} />;
}
