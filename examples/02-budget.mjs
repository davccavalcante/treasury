// Enforce budgets two ways: a pre-flight gate that blocks an over-budget call,
// and a running day cap that fires a depletion event when it is crossed.
// Run: node examples/02-budget.mjs (after `pnpm build`).

import { createTreasury, formatUsd } from "../dist/index.js";

const cheap = { inputTokens: 4000, outputTokens: 500 }; // ~$0.03 on opus
const heavy = { inputTokens: 20000, outputTokens: 4000 }; // ~$0.20 on opus

// A. Pre-flight gate: authorize before spending.
const gate = createTreasury({ budget: { perRequest: 0.1 }, clock: () => 0 });
for (const [name, call] of [
  ["cheap", cheap],
  ["heavy", heavy],
]) {
  const estimate = gate.estimate(call, "claude-opus-4.8").totalMicros;
  const decision = gate.authorize(estimate, { now: 0 });
  console.log(
    `  gate ${name.padEnd(5)} ${formatUsd(estimate).padStart(9)} -> ${decision.allowed ? "allowed" : `BLOCKED at ${decision.breachedScope} cap`}`,
  );
}

// B. Running day cap with a depletion alert.
console.log("  day cap $0.08:");
const day = createTreasury({
  budget: { perDay: 0.08 },
  clock: () => 0,
  onDepleted: (event) =>
    console.log(`    DEPLETED ${event.scope} cap, over by ${formatUsd(event.overageMicros)}`),
});
for (let i = 1; i <= 4; i += 1) {
  day.record(cheap, "claude-opus-4.8", { now: 0 });
  console.log(`    call ${i}: day total ${formatUsd(day.report({ now: 0 }).dayMicros)}`);
}
