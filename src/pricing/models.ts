/**
 * The default price table: sixteen provider profiles with input, output, and
 * prefix-cache economics. Rates are declared in whole US dollars per million
 * tokens for readability, then frozen as micro-USD per million tokens (the unit
 * every calculation uses).
 *
 * This is reference data as of 2026-07-01, deliberately overridable. Provider
 * pricing changes; pass your own table to any function, or override single
 * entries with `withPrices`. Treasury never fetches prices over the network,
 * the table is the single source of truth and the calculation is deterministic.
 */

import { MICROS_PER_USD } from "../money.js";
import { asModelId, type ModelId, type ModelPrice } from "../types.js";

/** The date this reference table reflects, surfaced so stale prices are visible. */
export const PRICE_TABLE_AS_OF = "2026-07-01";

/** Default staleness horizon in days: past this, refresh the table or pass your own. */
export const PRICE_TABLE_MAX_AGE_DAYS = 90;

/**
 * Age of the price table in whole days at `nowEpochMs`. Deterministic: the caller
 * supplies the time, so nothing here reads the clock. Provider prices change, so
 * an old table quietly makes every estimate wrong; check this and refresh or pass
 * your own table via `withPrices`.
 */
export function priceTableAgeDays(nowEpochMs: number, asOf: string = PRICE_TABLE_AS_OF): number {
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  return Math.floor((nowEpochMs - asOfMs) / 86_400_000);
}

/** True when the table is older than `maxAgeDays` at `nowEpochMs`. */
export function isPriceTableStale(
  nowEpochMs: number,
  maxAgeDays: number = PRICE_TABLE_MAX_AGE_DAYS,
  asOf: string = PRICE_TABLE_AS_OF,
): boolean {
  return priceTableAgeDays(nowEpochMs, asOf) > maxAgeDays;
}

interface DollarProfile {
  readonly model: string;
  readonly provider: string;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly contextWindow: number;
  readonly cacheMinTokens: number;
  readonly cacheTtlSeconds: number;
  readonly longContextThreshold?: number;
  readonly longContextMultiplier?: number;
}

const perMTok = (dollarsPerMTok: number): number => Math.round(dollarsPerMTok * MICROS_PER_USD);

function toPrice(profile: DollarProfile): ModelPrice {
  const base: ModelPrice = {
    model: asModelId(profile.model),
    provider: profile.provider,
    inputPerMTok: perMTok(profile.input),
    outputPerMTok: perMTok(profile.output),
    cacheReadPerMTok: perMTok(profile.cacheRead),
    cacheWritePerMTok: perMTok(profile.cacheWrite),
    contextWindow: profile.contextWindow,
    cacheMinTokens: profile.cacheMinTokens,
    cacheTtlSeconds: profile.cacheTtlSeconds,
  };
  if (profile.longContextThreshold !== undefined && profile.longContextMultiplier !== undefined) {
    return {
      ...base,
      longContextThreshold: profile.longContextThreshold,
      longContextMultiplier: profile.longContextMultiplier,
    };
  }
  return base;
}

const PROFILES: readonly DollarProfile[] = [
  // OpenAI
  {
    model: "gpt-5",
    provider: "openai",
    input: 1.25,
    output: 10,
    cacheRead: 0.125,
    cacheWrite: 1.5625,
    contextWindow: 400_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  {
    model: "gpt-5-mini",
    provider: "openai",
    input: 0.25,
    output: 2,
    cacheRead: 0.025,
    cacheWrite: 0.3125,
    contextWindow: 400_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  {
    model: "gpt-5-nano",
    provider: "openai",
    input: 0.05,
    output: 0.4,
    cacheRead: 0.005,
    cacheWrite: 0.0625,
    contextWindow: 400_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  // Anthropic
  {
    model: "claude-opus-4.8",
    provider: "anthropic",
    input: 5,
    output: 25,
    cacheRead: 0.5,
    cacheWrite: 6.25,
    contextWindow: 200_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 300,
  },
  {
    model: "claude-sonnet-5",
    provider: "anthropic",
    input: 3,
    output: 15,
    cacheRead: 0.3,
    cacheWrite: 3.75,
    contextWindow: 1_000_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 300,
    longContextThreshold: 200_000,
    longContextMultiplier: 2,
  },
  {
    model: "claude-haiku-4.5",
    provider: "anthropic",
    input: 1,
    output: 5,
    cacheRead: 0.1,
    cacheWrite: 1.25,
    contextWindow: 200_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 300,
  },
  // Google
  {
    model: "gemini-2.5-pro",
    provider: "google",
    input: 1.25,
    output: 10,
    cacheRead: 0.31,
    cacheWrite: 1.625,
    contextWindow: 1_000_000,
    cacheMinTokens: 2048,
    cacheTtlSeconds: 3600,
    longContextThreshold: 200_000,
    longContextMultiplier: 2,
  },
  {
    model: "gemini-2.5-flash",
    provider: "google",
    input: 0.3,
    output: 2.5,
    cacheRead: 0.075,
    cacheWrite: 0.3833,
    contextWindow: 1_000_000,
    cacheMinTokens: 2048,
    cacheTtlSeconds: 3600,
  },
  {
    model: "gemini-2.5-flash-lite",
    provider: "google",
    input: 0.1,
    output: 0.4,
    cacheRead: 0.025,
    cacheWrite: 0.13,
    contextWindow: 1_000_000,
    cacheMinTokens: 2048,
    cacheTtlSeconds: 3600,
  },
  // DeepSeek
  {
    model: "deepseek-v3.2",
    provider: "deepseek",
    input: 0.28,
    output: 0.42,
    cacheRead: 0.028,
    cacheWrite: 0.35,
    contextWindow: 128_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  {
    model: "deepseek-r1",
    provider: "deepseek",
    input: 0.55,
    output: 2.19,
    cacheRead: 0.14,
    cacheWrite: 0.55,
    contextWindow: 128_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  // Mistral, no useful prefix cache: read and write rates equal the input rate.
  {
    model: "mistral-large-2",
    provider: "mistral",
    input: 2,
    output: 6,
    cacheRead: 2,
    cacheWrite: 2,
    contextWindow: 128_000,
    cacheMinTokens: 4096,
    cacheTtlSeconds: 0,
  },
  // xAI
  {
    model: "grok-4",
    provider: "xai",
    input: 3,
    output: 15,
    cacheRead: 0.75,
    cacheWrite: 3.75,
    contextWindow: 256_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  {
    model: "grok-4-mini",
    provider: "xai",
    input: 0.3,
    output: 0.5,
    cacheRead: 0.075,
    cacheWrite: 0.375,
    contextWindow: 256_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 3600,
  },
  // Sakana Fugu (the closed orchestrator this ecosystem answers), priced at the
  // ceiling of the pool it orchestrates and doubling above 272k context.
  {
    model: "fugu",
    provider: "sakana",
    input: 2,
    output: 12,
    cacheRead: 0.2,
    cacheWrite: 2.5,
    contextWindow: 272_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 300,
  },
  {
    model: "fugu-ultra",
    provider: "sakana",
    input: 5,
    output: 30,
    cacheRead: 0.5,
    cacheWrite: 6.25,
    contextWindow: 272_000,
    cacheMinTokens: 1024,
    cacheTtlSeconds: 300,
    longContextThreshold: 272_000,
    longContextMultiplier: 2,
  },
];

/** The default, frozen price table keyed by model id. */
export const DEFAULT_PRICE_TABLE: ReadonlyMap<ModelId, ModelPrice> = new Map(
  PROFILES.map((profile) => {
    const price = toPrice(profile);
    return [price.model, price] as const;
  }),
);

/** All model ids in the default table, sorted for stable iteration. */
export const DEFAULT_MODEL_IDS: readonly ModelId[] = [...DEFAULT_PRICE_TABLE.keys()].sort();

/**
 * Return a new table derived from `base` (default: the built-in table) with the
 * given profiles added or replaced. Never mutates the input.
 */
export function withPrices(
  overrides: readonly ModelPrice[],
  base: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): ReadonlyMap<ModelId, ModelPrice> {
  const next = new Map(base);
  for (const price of overrides) next.set(price.model, price);
  return next;
}
