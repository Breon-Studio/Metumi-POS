import type { NextConfig } from "next";
import { BRAND } from "./brand/brand";

const site = process.env.NEXT_PUBLIC_SITE_URL || BRAND.website;

const nextConfig: NextConfig = {
  // Every page here is authenticated and shows live stock/sales, so nothing is prerendered.
  cacheComponents: false,
  poweredByHeader: false,
  // Product photos can be served from the shop's website (brand/brand.ts); thumbnails are resized by Next.js
  images: {
    remotePatterns: site ? [{ protocol: "https", hostname: new URL(site).hostname, pathname: "/**" }] : [],
    minimumCacheTTL: 60 * 60 * 24 * 7,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
