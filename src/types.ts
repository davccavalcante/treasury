/**
 * Cross-cutting domain types shared by the pricing, forecast, prefix-cache,
 * cascade, and budget modules. Module-specific shapes live next to their module.
 */

import type { UsdMicros } from "./money.js";

/** Opaque model identifier, e.g. "gpt-5", "claude-opus-4.8". */
export type ModelId = string & { readonly __brand: "ModelId" };

/** Narrow a bare string to a ModelId (no validation, just the brand). */
export function asModelId(value: string): ModelId {
  return value as ModelId;
}

/**
 * Token usage for a single model call. `cachedInputTokens` are input tokens
 * served from a provider prefix cache (billed at the cache-read rate);
 * `cacheWriteTokens` are input tokens written into the cache on this call
 * (billed at the cache-write rate). Both default to zero.
 */
export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens?: number;
  readonly cacheWriteTokens?: number;
}

/**
 * A provider price profile. All rates are micro-USD per one million tokens, so
 * they compose directly with the money helpers. Cache fields describe the
 * provider's prefix-cache economics and drive the prefix-cache planner.
 */
export interface ModelPrice {
  readonly model: ModelId;
  readonly provider: string;
  /** Micro-USD per million input tokens. */
  readonly inputPerMTok: number;
  /** Micro-USD per million output tokens. */
  readonly outputPerMTok: number;
  /** Micro-USD per million cached (read) input tokens. */
  readonly cacheReadPerMTok: number;
  /** Micro-USD per million tokens written to the prefix cache. */
  readonly cacheWritePerMTok: number;
  /** Total context window in tokens. */
  readonly contextWindow: number;
  /** Minimum prefix length in tokens the provider will cache. */
  readonly cacheMinTokens: number;
  /** Prefix-cache time to live, in seconds. */
  readonly cacheTtlSeconds: number;
  /** Input length above which long-context pricing applies, if any. */
  readonly longContextThreshold?: number;
  /** Multiplier applied to input and output rates above the threshold. */
  readonly longContextMultiplier?: number;
}

/** The itemised cost of a single model call, in micro-USD. */
export interface CostBreakdown {
  readonly model: ModelId;
  readonly inputMicros: UsdMicros;
  readonly outputMicros: UsdMicros;
  readonly cacheReadMicros: UsdMicros;
  readonly cacheWriteMicros: UsdMicros;
  readonly totalMicros: UsdMicros;
  /** True when long-context pricing was applied to this call. */
  readonly longContext: boolean;
}

/** A source of the current time in epoch milliseconds, injectable for tests. */
export type Clock = () => number;
