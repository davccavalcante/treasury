/**
 * Deterministic cost estimation over the price table. Given token usage and a
 * model, `estimateCost` returns an itemised breakdown in micro-USD, applying
 * long-context pricing when the call's total token footprint crosses the
 * provider's threshold. No network, no clock, no randomness.
 */

import { UnknownModelError } from "../errors.js";
import { addMicros, costOfTokens, micros, type UsdMicros } from "../money.js";
import type { CostBreakdown, ModelId, ModelPrice, TokenUsage } from "../types.js";
import { DEFAULT_PRICE_TABLE } from "./models.js";

/** Look up a model's price profile, throwing UnknownModelError if absent. */
export function priceOf(
  model: ModelId,
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): ModelPrice {
  const price = table.get(model);
  if (!price) throw new UnknownModelError(model);
  return price;
}

/** Total token footprint of a usage record, across all four billing buckets. */
export function totalTokens(usage: TokenUsage): number {
  return (
    usage.inputTokens +
    usage.outputTokens +
    (usage.cachedInputTokens ?? 0) +
    (usage.cacheWriteTokens ?? 0)
  );
}

/**
 * Itemise the cost of a single model call. Input and output are billed at the
 * base rate (times the long-context multiplier when applicable); cached input
 * is billed at the cache-read rate and freshly cached tokens at the cache-write
 * rate. The four buckets are disjoint.
 */
export function estimateCost(
  usage: TokenUsage,
  model: ModelId,
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): CostBreakdown {
  const price = priceOf(model, table);

  const footprint =
    usage.inputTokens + (usage.cachedInputTokens ?? 0) + (usage.cacheWriteTokens ?? 0);

  const longContext =
    price.longContextThreshold !== undefined &&
    price.longContextMultiplier !== undefined &&
    footprint > price.longContextThreshold;

  const multiplier = longContext ? (price.longContextMultiplier as number) : 1;

  const inputMicros = costOfTokens(usage.inputTokens, price.inputPerMTok * multiplier);
  const outputMicros = costOfTokens(usage.outputTokens, price.outputPerMTok * multiplier);
  const cacheReadMicros = costOfTokens(usage.cachedInputTokens ?? 0, price.cacheReadPerMTok);
  const cacheWriteMicros = costOfTokens(usage.cacheWriteTokens ?? 0, price.cacheWritePerMTok);

  const totalMicros: UsdMicros = addMicros(
    inputMicros,
    outputMicros,
    cacheReadMicros,
    cacheWriteMicros,
  );

  return {
    model,
    inputMicros,
    outputMicros,
    cacheReadMicros,
    cacheWriteMicros,
    totalMicros,
    longContext,
  };
}

/** Sum a set of breakdowns into a single micro-USD total. */
export function sumBreakdowns(breakdowns: readonly CostBreakdown[]): UsdMicros {
  return addMicros(...breakdowns.map((b) => b.totalMicros));
}

/** Convenience: the plain micro-USD total for a single call. */
export function costOf(
  usage: TokenUsage,
  model: ModelId,
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): UsdMicros {
  return micros(estimateCost(usage, model, table).totalMicros);
}
