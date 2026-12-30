import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Without it, a link that is used while offline replaces the page, and what is typed on it, with the browser's error.
  experimental: { useOffline: true },
  // The e2e run's dev server has its own folder, so that it can run beside your own `pnpm dev`.
  ...(process.env.E2E_RUN === "1" && { distDir: ".next-e2e", typescript: { tsconfigPath: "tsconfig.e2e.json" } }),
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
