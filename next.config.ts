import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here is authenticated and shows live stock/sales, so nothing is prerendered.
  cacheComponents: false,
  poweredByHeader: false,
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
