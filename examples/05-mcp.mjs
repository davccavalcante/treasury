// Expose Treasury as Model Context Protocol cost-policy tools.
// Run: node examples/05-mcp.mjs (after `pnpm build`).

import { createTreasuryTools } from "../dist/index.js";

const { tools, resource } = createTreasuryTools();

console.log(`Resource: ${resource.uri}`);
console.log(`Tools: ${tools.map((t) => t.name).join(", ")}`);

const forecast = tools.find((t) => t.name === "treasury_forecast");
console.log(
  "  forecast:",
  forecast.handler({
    steps: [
      { model: "gpt-5-mini", inputTokens: 4000, outputTokens: 800 },
      { model: "claude-opus-4.8", inputTokens: 2000, outputTokens: 1000 },
    ],
  }),
);

const budget = tools.find((t) => t.name === "treasury_budget");
console.log("  budget:", budget.handler({ estimateUsd: 0.03, perRequest: 0.02 }));

const cache = tools.find((t) => t.name === "treasury_cache");
console.log(
  "  cache:",
  cache.handler({ model: "claude-opus-4.8", prefixTokens: 8000, expectedReuses: 20 }),
);
