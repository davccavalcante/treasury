/**
 * `@takk/treasury`: cost governance for Massive Intelligence (IM) agent
 * orchestration. Hard per-request, per-task, and per-day USD budgets with
 * depletion events, pre-flight cost forecasting, prefix-cache break-even
 * planning across sixteen provider profiles, and cheapest-first cascade routing.
 * Zero runtime dependencies, node-free and network-free core, deterministic.
 *
 * The root re-exports the whole public surface. Import a subpath
 * (`@takk/treasury/pricing`, `/budget`, `/forecast`, `/prefixcache`, `/cascade`,
 * `/treasury`, `/mcp`, `/edge`, `/node`) to pull in only what you use.
 */

export * from "./budget/index.js";
export * from "./cascade/index.js";
export {
  BudgetExceededError,
  TreasuryError,
  type TreasuryErrorCode,
  UnknownModelError,
} from "./errors.js";
export * from "./forecast/index.js";
export * from "./mcp/index.js";
// Money and shared types
export {
  addMicros,
  costOfTokens,
  formatUsd,
  MICROS_PER_USD,
  micros,
  subMicros,
  TOKENS_PER_PRICE_UNIT,
  toUsd,
  type UsdMicros,
  usd,
} from "./money.js";
export { clamp, roundTo, safeCeil, sum } from "./numeric.js";
export * from "./prefixcache/index.js";
// Domain modules
export * from "./pricing/index.js";
export * from "./treasury/index.js";
export {
  asModelId,
  type Clock,
  type CostBreakdown,
  type ModelId,
  type ModelPrice,
  type TokenUsage,
} from "./types.js";
