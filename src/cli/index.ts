#!/usr/bin/env node
/**
 * The `treasury` command-line interface: an offline cost simulator over a plan
 * file. It forecasts an arrangement, simulates it against a budget, prints a
 * model's price profile, lists the price table, decides a prefix-cache write,
 * and plans a cascade. No network, deterministic. A plan or context file is
 * plain JSON as documented in SPEC.md.
 *
 * Stable exit codes: 0 success, 2 usage error, 10 file not found, 20 invalid
 * input, 30 budget exceeded.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BudgetLedger, budgetFromUsd } from "../budget/budget.js";
import { type CascadeInput, planCascade } from "../cascade/cascade.js";
import { TreasuryError } from "../errors.js";
import { type ForecastPlan, forecast } from "../forecast/forecast.js";
import { formatUsd, micros } from "../money.js";
import { type CacheContext, evaluateCache } from "../prefixcache/prefixcache.js";
import {
  DEFAULT_MODEL_IDS,
  DEFAULT_PRICE_TABLE,
  PRICE_TABLE_AS_OF,
  priceOf,
} from "../pricing/index.js";
import { asModelId } from "../types.js";

const VERSION = "1.0.0";

const EXIT = { ok: 0, usage: 2, notFound: 10, invalid: 20, budget: 30 } as const;

const HELP = `treasury ${VERSION}, cost governance for Massive Intelligence (IM) agent orchestration.

Usage:
  treasury <command> [options]

Commands:
  forecast <plan.json>    Forecast the USD cost of an arrangement of model calls.
  simulate <plan.json>    Forecast, then check it against a budget.
                          Options: --per-request <usd>, --per-task <usd>, --per-day <usd>
  price <model>           Print the price profile for one model.
  models                  List every model in the price table with its rates.
  cache <context.json>    Decide whether a prompt prefix is worth caching.
  plan <cascade.json>     Plan a cheapest-first cascade over a ladder of models.

Options:
  -h, --help              Show this help.
  -v, --version           Print the version.

A plan file is JSON: { "steps": [ { "model": "gpt-5-mini",
"usage": { "inputTokens": 1000, "outputTokens": 200 } } ], "variance": 0.15 }.
`;

function out(text: string): void {
  process.stdout.write(`${text}\n`);
}

function fail(code: number, message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

/** Load and parse a JSON file, mapping missing files and bad JSON to exit codes. */
function loadJson<T>(path: string): T {
  let raw: string;
  try {
    raw = readFileSync(resolve(path), "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return fail(EXIT.notFound, `File not found: ${path}`);
    return fail(EXIT.invalid, `Cannot read ${path}: ${(error as Error).message}`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fail(EXIT.invalid, `File is not valid JSON: ${path}`);
  }
}

/** Read a repeated `--flag value` numeric option from argv. */
function numberOption(args: readonly string[], flag: string): number | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined) fail(EXIT.usage, `Option ${flag} needs a value.`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) fail(EXIT.usage, `Option ${flag} needs a number, got "${value}".`);
  return parsed;
}

function cmdForecast(file: string | undefined): number {
  if (!file) return fail(EXIT.usage, "forecast needs a plan file. See treasury --help.");
  const plan = loadJson<ForecastPlan>(file);
  try {
    const result = forecast(plan);
    out(`Forecast: ${formatUsd(result.totalMicros)}`);
    out(`  band:   ${formatUsd(result.lowMicros)} to ${formatUsd(result.highMicros)}`);
    out(
      `  tokens: ${result.tokens.input} in, ${result.tokens.output} out, ${result.tokens.cachedInput} cached`,
    );
    for (const [model, spend] of result.perModel) {
      out(`  ${model}: ${formatUsd(spend)}`);
    }
    return EXIT.ok;
  } catch (error) {
    return fail(EXIT.invalid, describe(error));
  }
}

function cmdSimulate(file: string | undefined, args: readonly string[]): number {
  if (!file) return fail(EXIT.usage, "simulate needs a plan file. See treasury --help.");
  const plan = loadJson<ForecastPlan>(file);
  const perRequest = numberOption(args, "--per-request");
  const perTask = numberOption(args, "--per-task");
  const perDay = numberOption(args, "--per-day");
  const limits = budgetFromUsd({
    ...(perRequest !== undefined ? { perRequest } : {}),
    ...(perTask !== undefined ? { perTask } : {}),
    ...(perDay !== undefined ? { perDay } : {}),
  });
  try {
    const result = forecast(plan);
    const ledger = new BudgetLedger({ limits });
    const decision = ledger.authorize(result.totalMicros);
    out(`Forecast: ${formatUsd(result.totalMicros)}`);
    if (decision.allowed) {
      out("Budget:   within limits");
      return EXIT.ok;
    }
    out(`Budget:   EXCEEDED at the ${decision.breachedScope} cap`);
    return EXIT.budget;
  } catch (error) {
    return fail(EXIT.invalid, describe(error));
  }
}

function cmdPrice(model: string | undefined): number {
  if (!model) return fail(EXIT.usage, "price needs a model id. See treasury --help.");
  try {
    const price = priceOf(asModelId(model));
    out(`${price.model} (${price.provider})`);
    out(`  input:       ${formatUsd(micros(price.inputPerMTok))} / MTok`);
    out(`  output:      ${formatUsd(micros(price.outputPerMTok))} / MTok`);
    out(`  cache read:  ${formatUsd(micros(price.cacheReadPerMTok))} / MTok`);
    out(`  cache write: ${formatUsd(micros(price.cacheWritePerMTok))} / MTok`);
    out(`  context:     ${price.contextWindow} tokens`);
    return EXIT.ok;
  } catch (error) {
    return fail(EXIT.invalid, describe(error));
  }
}

function cmdModels(): number {
  out(
    `Price table as of ${PRICE_TABLE_AS_OF} (override with withPrices; prices change over time).`,
  );
  for (const id of DEFAULT_MODEL_IDS) {
    const price = DEFAULT_PRICE_TABLE.get(id);
    if (!price) continue;
    out(
      `${id.padEnd(24)} ${formatUsd(micros(price.inputPerMTok)).padStart(10)} in  ${formatUsd(micros(price.outputPerMTok)).padStart(10)} out`,
    );
  }
  return EXIT.ok;
}

function cmdCache(file: string | undefined): number {
  if (!file) return fail(EXIT.usage, "cache needs a context file. See treasury --help.");
  const context = loadJson<CacheContext>(file);
  try {
    const decision = evaluateCache(context);
    out(`Cache ${decision.model}: ${decision.cacheable ? "RECOMMENDED" : "skip"}`);
    out(`  break-even reuses: ${decision.economics.breakEvenReuses}`);
    out(`  net savings:       ${formatUsd(decision.economics.netSavingsMicros)}`);
    if (decision.killedBy.length > 0) out(`  killed by:         ${decision.killedBy.join(", ")}`);
    return EXIT.ok;
  } catch (error) {
    return fail(EXIT.invalid, describe(error));
  }
}

function cmdPlan(file: string | undefined): number {
  if (!file) return fail(EXIT.usage, "plan needs a cascade file. See treasury --help.");
  const input = loadJson<CascadeInput>(file);
  try {
    const result = planCascade(input);
    out(`Cascade (cheapest first):`);
    for (const rung of result.rungs) {
      out(`  ${rung.model.padEnd(24)} ${formatUsd(rung.costMicros).padStart(10)}`);
    }
    out(`  expected:   ${formatUsd(result.expectedMicros)}`);
    out(`  best case:  ${formatUsd(result.bestCaseMicros)}`);
    out(`  worst case: ${formatUsd(result.worstCaseMicros)}`);
    if (result.droppedModels.length > 0) {
      out(`  dropped (over budget): ${result.droppedModels.join(", ")}`);
    }
    return EXIT.ok;
  } catch (error) {
    return fail(EXIT.invalid, describe(error));
  }
}

function describe(error: unknown): string {
  if (error instanceof TreasuryError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function main(argv: readonly string[]): number {
  const [command, ...rest] = argv;
  switch (command) {
    case undefined:
    case "-h":
    case "--help":
      out(HELP);
      return EXIT.ok;
    case "-v":
    case "--version":
      out(VERSION);
      return EXIT.ok;
    case "forecast":
      return cmdForecast(rest[0]);
    case "simulate":
      return cmdSimulate(rest[0], rest);
    case "price":
      return cmdPrice(rest[0]);
    case "models":
      return cmdModels();
    case "cache":
      return cmdCache(rest[0]);
    case "plan":
      return cmdPlan(rest[0]);
    default:
      return fail(EXIT.usage, `Unknown command "${command}". See treasury --help.`);
  }
}

process.exit(main(process.argv.slice(2)));
