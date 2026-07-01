// Decide whether caching a prompt prefix is worth it, and never write an
// unprofitable cache. Run: node examples/03-prefix-cache.mjs (after `pnpm build`).

import { evaluateCache, formatUsd } from "../dist/index.js";

for (const reuses of [1, 2, 20]) {
  const decision = evaluateCache({
    model: "claude-opus-4.8",
    prefixTokens: 8000,
    expectedReuses: reuses,
  });
  const verdict = decision.cacheable ? "CACHE" : "skip";
  console.log(
    `  ${reuses.toString().padStart(2)} reuses -> ${verdict.padEnd(6)} break-even ${decision.economics.breakEvenReuses}, net ${formatUsd(decision.economics.netSavingsMicros)}` +
      (decision.killedBy.length ? `, killed by ${decision.killedBy.join(", ")}` : ""),
  );
}

// A provider with no read discount can never profit from a cache write.
const mistral = evaluateCache({
  model: "mistral-large-2",
  prefixTokens: 8000,
  expectedReuses: 100,
});
console.log(
  `  mistral-large-2 -> ${mistral.cacheable ? "CACHE" : "skip"} (${mistral.killedBy.join(", ")})`,
);
