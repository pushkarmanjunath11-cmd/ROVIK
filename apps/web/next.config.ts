import type { NextConfig } from "next";

/**
 * The workspace packages ship TypeScript source rather than build output, so Next must
 * transpile them. This keeps the monorepo free of a build step during development and
 * means a change in the analysis engine is picked up by fast refresh.
 */
const nextConfig: NextConfig = {
  transpilePackages: [
    "@apexlab/telemetry-core",
    "@apexlab/telemetry-f1",
    "@apexlab/sim",
    "@apexlab/db",
  ],
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
  serverExternalPackages: ["pg", "argon2", "ws"],
};

export default nextConfig;
