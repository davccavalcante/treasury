// Micro-benchmark of the deterministic hot paths, run against dist/. Numbers are
// throughput on the current machine; they are illustrative, not a promise.
// Run: node benchmarks/index.mjs (after `pnpm build`).

import { performance } from "node:perf_hooks";
import {
  BudgetLedger,
  budgetFromUsd,
  estimateCost,
  evaluateCache,
  forecast,
  planCascade,
} from "../dist/index.js";

function bench(name, iterations, fn) {
  // Warm up, then discard.
  for (let i = 0; i < Math.min(1000, iterations); i += 1) fn(i);
  const start = performance.now();
  for (let i = 0; i < iterations; i += 1) fn(i);
  const ms = performance.now() - start;
  const perSecond = Math.round(iterations / (ms / 1000));
  console.log(`  ${name.padEnd(28)} ${perSecond.toLocaleString("en-US").padStart(14)} ops/s`);
}

const usage = { inputTokens: 4000, outputTokens: 800 };
const plan = {
  steps: [
    { model: "gpt-5-mini", usage },
    { model: "claude-opus-4.8", usage },
    { model: "gemini-2.5-flash", usage },
  ],
};
const ladder = {
  ladder: [
    { model: "claude-opus-4.8", usage },
    { model: "gpt-5-nano", usage },
    { model: "gpt-5-mini", usage },
  ],
};

console.log("Treasury benchmark (higher is better):");
bench("estimateCost", 2_000_000, () => estimateCost(usage, "gpt-5-mini"));
bench("forecast (3 steps)", 500_000, () => forecast(plan));
bench("evaluateCache (9 rules)", 1_000_000, () =>
  evaluateCache({ model: "claude-opus-4.8", prefixTokens: 8000, expectedReuses: 20 }),
);
bench("planCascade (3 rungs)", 500_000, () => planCascade(ladder));

const ledger = new BudgetLedger({ limits: budgetFromUsd({ perDay: 1_000_000 }), clock: () => 0 });
bench("budget authorize+record", 1_000_000, (i) => {
  ledger.authorize(100, { taskId: "t", now: 0 });
  ledger.record(1, { taskId: `t${i & 15}`, now: 0 });
});
