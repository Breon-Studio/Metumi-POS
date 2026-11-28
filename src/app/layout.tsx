import type { Metadata, Viewport } from "next";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/dm-serif-display/400.css";
import "./globals.css";
import { BRAND } from "@brand/brand";

export const metadata: Metadata = {
  title: { default: BRAND.appName, template: `%s · ${BRAND.shortName}` },
  description: `Stock management and point of sale for ${BRAND.name}`,
  manifest: "/manifest.webmanifest",
  icons: { icon: "/logo.png", apple: "/logo.png" },
};

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full bg-cream font-sans text-charcoal">{children}</body>
    </html>
  );
}
