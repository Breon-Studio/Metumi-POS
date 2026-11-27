import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Metumi Stock & POS", template: "%s · Metumi" },
  description: "Stock management and point of sale for Metumi Paints Centre",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { themeColor: "#0f3d3e", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-stone-100 text-stone-900">{children}</body>
    </html>
  );
}
