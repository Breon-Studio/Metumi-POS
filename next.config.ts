import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here is authenticated and shows live stock/sales, so nothing is prerendered.
  cacheComponents: false,
  poweredByHeader: false,
  // Product photos are served from the website; thumbnails are resized by Next.js
  images: {
    remotePatterns: [{ protocol: "https", hostname: "metumipaints.com", pathname: "/assets/**" }],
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
