import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Mirrors apps/web/tsconfig.json's "@/*" path so tests can import route/component
      // files the same way the app itself does, without a second set of relative paths.
      "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)),
      // See vitest.server-only-shim.ts — replaces Next's own webpack-only substitution.
      "server-only": fileURLToPath(new URL("./vitest.server-only-shim.ts", import.meta.url)),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts"],
    environment: "node",
    globals: false,
    coverage: { reporter: ["text", "lcov"] },
  },
});
