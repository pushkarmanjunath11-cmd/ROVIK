import { FlatCompat } from "@eslint/eslintrc";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// eslint-config-next 15.5.23 still ships legacy-format shareable configs (no dedicated
// flat export), so FlatCompat bridges them — this is Next's own documented path for the
// current transitional period, not a workaround.
const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [".next/**", "next-env.d.ts"],
  },
];

export default eslintConfig;
