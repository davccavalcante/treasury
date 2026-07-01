/**
 * `@takk/treasury/prefixcache`: break-even prefix-cache planning with nine
 * explicit cache-kill rules and a guarantee against unprofitable cache writes.
 */

export {
  breakEvenReuses,
  CACHE_KILL_RULE_COUNT,
  CACHE_KILL_RULES,
  type CacheContext,
  type CacheDecision,
  type CacheEconomics,
  type CacheKillRule,
  cacheEconomics,
  evaluateCache,
  shouldCache,
} from "./prefixcache.js";
