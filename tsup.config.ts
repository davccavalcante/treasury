import { defineConfig } from "tsup";

/**
 * Dual ESM + CJS build with per-export entry points, so every subpath in the
 * package.json `exports` map resolves to a real file with matching types. The
 * core is node-free and network-free; only `node/index.ts` touches `node:fs`
 * and `node:path`.
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "pricing/index": "src/pricing/index.ts",
    "budget/index": "src/budget/index.ts",
    "forecast/index": "src/forecast/index.ts",
    "prefixcache/index": "src/prefixcache/index.ts",
    "cascade/index": "src/cascade/index.ts",
    "treasury/index": "src/treasury/index.ts",
    "mcp/index": "src/mcp/index.ts",
    "edge/index": "src/edge/index.ts",
    "node/index": "src/node/index.ts",
    "cli/index": "src/cli/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  splitting: false,
  treeshake: true,
  target: "node20",
  outDir: "dist",
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
});
