/**
 * Pre-flight cost forecasting. Given an arrangement, an ordered list of model
 * calls with their expected token usage, `forecast` returns the total micro-USD
 * cost, a per-step and per-model breakdown, aggregate token counts, and a
 * confidence band. Everything is deterministic; the band is a declared variance,
 * not a random draw.
 */

import { addMicros, micros, type UsdMicros } from "../money.js";
import { clamp } from "../numeric.js";
import { DEFAULT_PRICE_TABLE } from "../pricing/models.js";
import { estimateCost } from "../pricing/pricing.js";
import type { CostBreakdown, ModelId, ModelPrice, TokenUsage } from "../types.js";

/** One planned model call. */
export interface ForecastStep {
  readonly model: ModelId;
  readonly usage: TokenUsage;
  readonly label?: string;
}

/** An arrangement: the ordered set of calls a task is expected to make. */
export interface ForecastPlan {
  readonly steps: readonly ForecastStep[];
  readonly label?: string;
}

export interface ForecastStepResult {
  readonly label?: string;
  readonly model: ModelId;
  readonly breakdown: CostBreakdown;
}

export interface ForecastTokens {
  readonly input: number;
  readonly output: number;
  readonly cachedInput: number;
  readonly cacheWrite: number;
  readonly total: number;
}

export interface ForecastResult {
  readonly totalMicros: UsdMicros;
  /** Lower bound of the confidence band. */
  readonly lowMicros: UsdMicros;
  /** Upper bound of the confidence band. */
  readonly highMicros: UsdMicros;
  readonly steps: readonly ForecastStepResult[];
  readonly perModel: ReadonlyMap<ModelId, UsdMicros>;
  readonly tokens: ForecastTokens;
}

export interface ForecastOptions {
  readonly table?: ReadonlyMap<ModelId, ModelPrice>;
  /** Half-width of the confidence band as a fraction, default 0.15 (plus/minus 15%). */
  readonly variance?: number;
}

function addUsage(acc: ForecastTokens, usage: TokenUsage): ForecastTokens {
  return {
    input: acc.input + usage.inputTokens,
    output: acc.output + usage.outputTokens,
    cachedInput: acc.cachedInput + (usage.cachedInputTokens ?? 0),
    cacheWrite: acc.cacheWrite + (usage.cacheWriteTokens ?? 0),
    total:
      acc.total +
      usage.inputTokens +
      usage.outputTokens +
      (usage.cachedInputTokens ?? 0) +
      (usage.cacheWriteTokens ?? 0),
  };
}

/** Forecast the cost of an arrangement before any call is made. */
export function forecast(plan: ForecastPlan, options: ForecastOptions = {}): ForecastResult {
  const table = options.table ?? DEFAULT_PRICE_TABLE;
  const variance = clamp(options.variance ?? 0.15, 0, 1);

  const steps: ForecastStepResult[] = [];
  const perModel = new Map<ModelId, UsdMicros>();
  let tokens: ForecastTokens = { input: 0, output: 0, cachedInput: 0, cacheWrite: 0, total: 0 };

  for (const step of plan.steps) {
    const breakdown = estimateCost(step.usage, step.model, table);
    steps.push(
      step.label !== undefined
        ? { label: step.label, model: step.model, breakdown }
        : { model: step.model, breakdown },
    );
    perModel.set(
      step.model,
      addMicros(perModel.get(step.model) ?? micros(0), breakdown.totalMicros),
    );
    tokens = addUsage(tokens, step.usage);
  }

  const totalMicros = addMicros(...steps.map((s) => s.breakdown.totalMicros));
  const lowMicros = micros(Math.round(totalMicros * (1 - variance)));
  const highMicros = micros(Math.round(totalMicros * (1 + variance)));

  return { totalMicros, lowMicros, highMicros, steps, perModel, tokens };
}
