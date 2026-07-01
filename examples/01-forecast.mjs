// Forecast the cost of an arrangement before running it.
// Run: node examples/01-forecast.mjs (after `pnpm build`).

import { forecast, formatUsd } from "../dist/index.js";

const plan = {
  label: "research-and-review",
  steps: [
    { model: "gpt-5-mini", usage: { inputTokens: 6000, outputTokens: 900 }, label: "draft" },
    { model: "gemini-2.5-flash", usage: { inputTokens: 6000, outputTokens: 600 }, label: "expand" },
    { model: "claude-opus-4.8", usage: { inputTokens: 3000, outputTokens: 1500 }, label: "review" },
  ],
};

const result = forecast(plan, { variance: 0.15 });

console.log(`Arrangement: ${plan.label}`);
console.log(`  total:  ${formatUsd(result.totalMicros)}`);
console.log(`  band:   ${formatUsd(result.lowMicros)} to ${formatUsd(result.highMicros)}`);
console.log(`  tokens: ${result.tokens.input} in, ${result.tokens.output} out`);
for (const [model, spend] of result.perModel) {
  console.log(`  ${model.padEnd(20)} ${formatUsd(spend)}`);
}
