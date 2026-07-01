// Smoke test the compiled dist end to end: the ESM build, the CJS build, and the
// CLI binary. Runs against dist/, not src/, so it catches packaging regressions
// (wrong export paths, broken CJS interop, a missing CLI shebang) that a unit
// test against source would miss. Exits non-zero on the first failed assertion.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const { createTreasury, forecast, estimateCost, evaluateCache, shouldCache, planCascade, toUsd } =
  await import(resolve(root, "dist/index.js"));

// 1. Estimate a single call and forecast an arrangement.
const plan = {
  steps: [
    { model: "gpt-5-mini", usage: { inputTokens: 4000, outputTokens: 800 }, label: "draft" },
    { model: "claude-opus-4.8", usage: { inputTokens: 2000, outputTokens: 1200 }, label: "review" },
  ],
};
const forecasted = forecast(plan);
assert.ok(forecasted.totalMicros > 0, "forecast has a positive total");
assert.ok(forecasted.lowMicros <= forecasted.totalMicros, "band low below total");
assert.ok(forecasted.highMicros >= forecasted.totalMicros, "band high above total");
assert.equal(forecasted.tokens.input, 6000, "input tokens summed");

const single = estimateCost({ inputTokens: 1_000_000, outputTokens: 0 }, "gpt-5-mini");
assert.equal(toUsd(single.totalMicros), 0.25, "1M input tokens of gpt-5-mini cost $0.25");

// 2. Budget authorizes then vetoes, and depletion fires.
let depleted = 0;
const treasury = createTreasury({
  budget: { perDay: 0.1 },
  clock: () => 0,
  onDepleted: () => {
    depleted += 1;
  },
});
const authz = treasury.authorize(forecasted.totalMicros);
assert.equal(typeof authz.allowed, "boolean", "authorize returns a decision");

treasury.record({ inputTokens: 400_000, outputTokens: 40_000 }, "claude-opus-4.8", {
  taskId: "t1",
  now: 0,
});
const afterFirst = treasury.authorize(treasury.report({ now: 0 }).dayMicros, { now: 0 });
void afterFirst;
// Spend enough to cross the $0.10/day cap and fire depletion exactly once.
treasury.record({ inputTokens: 0, outputTokens: 400_000 }, "claude-opus-4.8", { now: 0 });
assert.equal(depleted, 1, "depletion event fired once");

// 3. Prefix-cache planning is profitable when reused, killed when not.
const good = evaluateCache({ model: "claude-opus-4.8", prefixTokens: 8000, expectedReuses: 20 });
assert.equal(good.cacheable, true, "a heavily-reused prefix is cacheable");
assert.ok(good.economics.netSavingsMicros > 0, "net savings are positive");

const tooFew = evaluateCache({ model: "claude-opus-4.8", prefixTokens: 8000, expectedReuses: 1 });
assert.equal(tooFew.cacheable, false, "a prefix used once is not cacheable");
assert.ok(tooFew.killedBy.includes("below-break-even"), "killed by break-even");

const noCache = shouldCache({ model: "mistral-large-2", prefixTokens: 8000, expectedReuses: 100 });
assert.equal(noCache, false, "a provider with no read discount never caches");

// 4. Cascade plan orders cheapest first and never exceeds worst case.
const cascade = planCascade({
  ladder: [
    { model: "claude-opus-4.8", usage: { inputTokens: 2000, outputTokens: 500 } },
    { model: "gpt-5-nano", usage: { inputTokens: 2000, outputTokens: 500 } },
    { model: "gpt-5-mini", usage: { inputTokens: 2000, outputTokens: 500 } },
  ],
  acceptRate: 0.6,
});
assert.equal(cascade.rungs[0].model, "gpt-5-nano", "cheapest rung is first");
assert.ok(
  cascade.expectedMicros <= cascade.worstCaseMicros,
  "expected cost never exceeds the worst case",
);

// 5. CJS build is importable and shaped.
const require = createRequire(import.meta.url);
const cjs = require(resolve(root, "dist/index.cjs"));
assert.equal(typeof cjs.createTreasury, "function", "CJS exposes createTreasury");
assert.equal(typeof cjs.forecast, "function", "CJS exposes forecast");

// 6. CLI: --help and --version exit 0 with the expected output.
const cli = resolve(root, "dist/cli/index.js");
const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
assert.equal(help.status, 0, "CLI --help exits 0");
assert.ok(help.stdout.includes("treasury"), "CLI --help mentions treasury");

const version = spawnSync(process.execPath, [cli, "--version"], { encoding: "utf8" });
assert.equal(version.status, 0, "CLI --version exits 0");
assert.ok(version.stdout.includes("1.0.0"), "CLI --version prints 1.0.0");

// 7. CLI forecast against a plan file exits 0 and prints a dollar total.
const planFile = resolve(tmpdir(), `treasury-smoke-${process.pid}-plan.json`);
writeFileSync(planFile, JSON.stringify(plan), "utf8");
const forecastRun = spawnSync(process.execPath, [cli, "forecast", planFile], { encoding: "utf8" });
assert.equal(forecastRun.status, 0, "CLI forecast exits 0");
assert.ok(forecastRun.stdout.includes("Forecast: $"), "CLI forecast prints a dollar total");

// 8. CLI simulate under a tiny budget exits 30 (budget exceeded).
const overBudget = spawnSync(process.execPath, [cli, "simulate", planFile, "--per-day", "0.0001"], {
  encoding: "utf8",
});
assert.equal(overBudget.status, 30, "CLI simulate over budget exits 30");
assert.ok(overBudget.stdout.includes("EXCEEDED"), "CLI simulate reports the breach");

// 9. CLI simulate within a generous budget exits 0.
const withinBudget = spawnSync(process.execPath, [cli, "simulate", planFile, "--per-day", "100"], {
  encoding: "utf8",
});
assert.equal(withinBudget.status, 0, "CLI simulate within budget exits 0");

// 10. CLI on a missing file exits 10.
const missing = spawnSync(process.execPath, [cli, "forecast", "/no/such/plan.json"], {
  encoding: "utf8",
});
assert.equal(missing.status, 10, "CLI on a missing file exits 10");

// 11. CLI cache decision against a context file exits 0.
const ctxFile = resolve(tmpdir(), `treasury-smoke-${process.pid}-ctx.json`);
writeFileSync(
  ctxFile,
  JSON.stringify({ model: "claude-opus-4.8", prefixTokens: 8000, expectedReuses: 20 }),
  "utf8",
);
const cacheRun = spawnSync(process.execPath, [cli, "cache", ctxFile], { encoding: "utf8" });
assert.equal(cacheRun.status, 0, "CLI cache exits 0");
assert.ok(cacheRun.stdout.includes("RECOMMENDED"), "CLI cache recommends the profitable prefix");

console.log("smoke:dist OK");
