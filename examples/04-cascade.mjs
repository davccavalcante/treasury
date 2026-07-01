// Plan a cheapest-first cascade: try the cheap model, escalate only if needed.
// Run: node examples/04-cascade.mjs (after `pnpm build`).

import { formatUsd, planCascade } from "../dist/index.js";

const usage = { inputTokens: 3000, outputTokens: 800 };
const plan = planCascade({
  ladder: [
    { model: "claude-opus-4.8", usage, acceptProbability: 0.95 },
    { model: "gpt-5-nano", usage, acceptProbability: 0.5 },
    { model: "gpt-5-mini", usage, acceptProbability: 0.8 },
  ],
});

console.log("Cascade (cheapest first):");
for (const rung of plan.rungs) {
  console.log(
    `  ${rung.model.padEnd(20)} ${formatUsd(rung.costMicros).padStart(10)}  reach ${(rung.reachProbability * 100).toFixed(0)}%`,
  );
}
console.log(`  expected:   ${formatUsd(plan.expectedMicros)}`);
console.log(`  best case:  ${formatUsd(plan.bestCaseMicros)}`);
console.log(`  worst case: ${formatUsd(plan.worstCaseMicros)}`);
