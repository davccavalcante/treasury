/**
 * Prefix-cache planning. Providers let you cache a stable prompt prefix and
 * replay it at a discounted read rate, but the first write costs a premium, so
 * caching only pays once a prefix is reused enough times. This module encodes
 * the break-even math and nine explicit cache-kill rules, and guarantees it
 * never recommends an unprofitable cache write.
 *
 * All money is micro-USD. The calculation is deterministic: no clock beyond an
 * optional injected `now`, no network, no randomness.
 */

import { costOfTokens, micros, subMicros, type UsdMicros } from "../money.js";
import { safeCeil } from "../numeric.js";
import { DEFAULT_PRICE_TABLE } from "../pricing/models.js";
import { priceOf } from "../pricing/pricing.js";
import type { ModelId, ModelPrice } from "../types.js";

/** Inputs describing a candidate prefix and how it will be reused. */
export interface CacheContext {
  readonly model: ModelId;
  /** Length of the stable prefix in tokens. */
  readonly prefixTokens: number;
  /** How many calls (including the first) will use this prefix. */
  readonly expectedReuses: number;
  /** The prefix bytes are identical every call. Default true. */
  readonly deterministicPrefix?: boolean;
  /** The system prompt does not change between calls. Default true. */
  readonly systemPromptStable?: boolean;
  /** The tool/function set does not change between calls. Default true. */
  readonly toolsetStable?: boolean;
  /** Nothing volatile precedes the cacheable region. Default true. */
  readonly stableLeftPrefix?: boolean;
  /** Seconds elapsed since the prefix was last written. Default 0. */
  readonly secondsSinceWrite?: number;
}

/** Break-even and profitability figures for a prefix. */
export interface CacheEconomics {
  /** Minimum number of calls at which caching is at least as cheap. */
  readonly breakEvenReuses: number;
  /** Net micro-USD saved across `expectedReuses` calls (may be negative). */
  readonly netSavingsMicros: UsdMicros;
  /** Micro-USD to cache without a cache (input rate on every call). */
  readonly uncachedMicros: UsdMicros;
  /** Micro-USD to cache with a cache (one write plus per-call reads). */
  readonly cachedMicros: UsdMicros;
}

/** A cache-kill rule: a named predicate that vetoes caching when it fires. */
export interface CacheKillRule {
  readonly id: string;
  readonly reason: string;
  fires(context: Required<CacheContext>, price: ModelPrice, economics: CacheEconomics): boolean;
}

/** The full cache decision for a prefix. */
export interface CacheDecision {
  readonly model: ModelId;
  readonly cacheable: boolean;
  /** Ids of every kill rule that fired, empty when caching is recommended. */
  readonly killedBy: readonly string[];
  readonly economics: CacheEconomics;
}

function withDefaults(context: CacheContext): Required<CacheContext> {
  return {
    model: context.model,
    prefixTokens: context.prefixTokens,
    expectedReuses: context.expectedReuses,
    deterministicPrefix: context.deterministicPrefix ?? true,
    systemPromptStable: context.systemPromptStable ?? true,
    toolsetStable: context.toolsetStable ?? true,
    stableLeftPrefix: context.stableLeftPrefix ?? true,
    secondsSinceWrite: context.secondsSinceWrite ?? 0,
  };
}

/**
 * Minimum number of calls at which caching a `prefixTokens` prefix breaks even.
 * Returns Infinity when the provider offers no read discount (caching can never
 * pay).
 */
export function breakEvenReuses(price: ModelPrice, prefixTokens: number): number {
  const perCallSaving =
    costOfTokens(prefixTokens, price.inputPerMTok) -
    costOfTokens(prefixTokens, price.cacheReadPerMTok);
  if (perCallSaving <= 0) return Number.POSITIVE_INFINITY;
  const writePremium = costOfTokens(prefixTokens, price.cacheWritePerMTok);
  return safeCeil(writePremium / perCallSaving);
}

/** Compute the cache economics for a prefix over `expectedReuses` calls. */
export function cacheEconomics(price: ModelPrice, context: CacheContext): CacheEconomics {
  const inputPerCall = costOfTokens(context.prefixTokens, price.inputPerMTok);
  const readPerCall = costOfTokens(context.prefixTokens, price.cacheReadPerMTok);
  const write = costOfTokens(context.prefixTokens, price.cacheWritePerMTok);
  const reuses = Math.max(0, context.expectedReuses);

  const uncachedMicros = micros(inputPerCall * reuses);
  // One write, then a discounted read on every call.
  const cachedMicros = micros(write + readPerCall * reuses);
  const netSavingsMicros = subMicros(uncachedMicros, cachedMicros);

  return {
    breakEvenReuses: breakEvenReuses(price, context.prefixTokens),
    netSavingsMicros,
    uncachedMicros,
    cachedMicros,
  };
}

/**
 * The nine cache-kill rules. Each is a self-contained, inspectable predicate;
 * any that fires vetoes the cache write. The final two guarantee Treasury never
 * recommends a write that would not pay for itself.
 */
export const CACHE_KILL_RULES: readonly CacheKillRule[] = [
  {
    id: "below-min-tokens",
    reason: "prefix is shorter than the provider's minimum cacheable length",
    fires: (ctx, price) => ctx.prefixTokens < price.cacheMinTokens,
  },
  {
    id: "no-provider-cache",
    reason: "provider offers no read discount over the input rate",
    fires: (_ctx, price) => price.cacheReadPerMTok >= price.inputPerMTok,
  },
  {
    id: "non-deterministic-prefix",
    reason: "prefix content varies between calls",
    fires: (ctx) => !ctx.deterministicPrefix,
  },
  {
    id: "system-prompt-changed",
    reason: "system prompt is not stable across calls",
    fires: (ctx) => !ctx.systemPromptStable,
  },
  {
    id: "toolset-changed",
    reason: "tool or function set changes between calls",
    fires: (ctx) => !ctx.toolsetStable,
  },
  {
    id: "unstable-left-prefix",
    reason: "a volatile token precedes the cacheable region",
    fires: (ctx) => !ctx.stableLeftPrefix,
  },
  {
    id: "ttl-expired",
    reason: "prefix would have expired from the cache before reuse",
    fires: (ctx, price) =>
      price.cacheTtlSeconds > 0 && ctx.secondsSinceWrite > price.cacheTtlSeconds,
  },
  {
    id: "below-break-even",
    reason: "expected reuses are below the break-even count",
    fires: (ctx, _price, economics) => ctx.expectedReuses < economics.breakEvenReuses,
  },
  {
    id: "unprofitable-write",
    reason: "net savings across the expected reuses are not positive",
    fires: (_ctx, _price, economics) => economics.netSavingsMicros <= 0,
  },
];

/** The number of kill rules, surfaced so the "nine rules" invariant is testable. */
export const CACHE_KILL_RULE_COUNT = CACHE_KILL_RULES.length;

/**
 * Evaluate whether a prefix should be cached. Returns every kill rule that
 * fired; `cacheable` is true only when none fired, which by construction means
 * the write is profitable.
 */
export function evaluateCache(
  context: CacheContext,
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): CacheDecision {
  const price = priceOf(context.model, table);
  const full = withDefaults(context);
  const economics = cacheEconomics(price, context);

  const killedBy: string[] = [];
  for (const rule of CACHE_KILL_RULES) {
    if (rule.fires(full, price, economics)) killedBy.push(rule.id);
  }

  return {
    model: context.model,
    cacheable: killedBy.length === 0,
    killedBy,
    economics,
  };
}

/**
 * The guarantee: return true only when caching this prefix is safe and
 * profitable. Never returns true for an unprofitable write.
 */
export function shouldCache(
  context: CacheContext,
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): boolean {
  return evaluateCache(context, table).cacheable;
}
