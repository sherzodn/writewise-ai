import type { NextConfig } from "next";

// Cache Components is intentionally disabled: every page is per-student and changes after each
// answer, so request-time rendering is simpler and correct. See docs/ARCHITECTURE.md §2.
const nextConfig: NextConfig = {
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
