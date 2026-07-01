import { describe, expect, it } from "vitest";
import {
  breakEvenReuses,
  CACHE_KILL_RULE_COUNT,
  cacheEconomics,
  evaluateCache,
  shouldCache,
} from "../src/prefixcache/index.js";
import { priceOf } from "../src/pricing/index.js";
import { asModelId } from "../src/types.js";

const opus = asModelId("claude-opus-4.8");

describe("prefixcache", () => {
  it("exposes exactly nine cache-kill rules", () => {
    expect(CACHE_KILL_RULE_COUNT).toBe(9);
  });

  it("computes break-even reuses from the write premium and per-call saving", () => {
    // 8k-token opus prefix: write premium $0.05, per-call saving $0.036 -> ceil = 2.
    expect(breakEvenReuses(priceOf(opus), 8000)).toBe(2);
  });

  it("returns Infinity break-even when a provider offers no read discount", () => {
    expect(breakEvenReuses(priceOf(asModelId("mistral-large-2")), 8000)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("recommends caching a heavily-reused, stable prefix", () => {
    const decision = evaluateCache({ model: opus, prefixTokens: 8000, expectedReuses: 20 });
    expect(decision.cacheable).toBe(true);
    expect(decision.killedBy).toEqual([]);
    expect(decision.economics.netSavingsMicros).toBeGreaterThan(0);
  });

  it("kills below break-even and never recommends an unprofitable write", () => {
    const decision = evaluateCache({ model: opus, prefixTokens: 8000, expectedReuses: 1 });
    expect(decision.cacheable).toBe(false);
    expect(decision.killedBy).toContain("below-break-even");
    expect(decision.killedBy).toContain("unprofitable-write");
  });

  it("kills a prefix shorter than the provider minimum", () => {
    expect(
      evaluateCache({ model: opus, prefixTokens: 500, expectedReuses: 50 }).killedBy,
    ).toContain("below-min-tokens");
  });

  it("kills when the provider offers no cache discount", () => {
    const decision = evaluateCache({
      model: asModelId("mistral-large-2"),
      prefixTokens: 8000,
      expectedReuses: 100,
    });
    expect(decision.cacheable).toBe(false);
    expect(decision.killedBy).toContain("no-provider-cache");
  });

  it("kills on expired TTL, volatility, and changed context", () => {
    const base = { model: opus, prefixTokens: 8000, expectedReuses: 20 } as const;
    expect(evaluateCache({ ...base, secondsSinceWrite: 400 }).killedBy).toContain("ttl-expired");
    expect(evaluateCache({ ...base, deterministicPrefix: false }).killedBy).toContain(
      "non-deterministic-prefix",
    );
    expect(evaluateCache({ ...base, systemPromptStable: false }).killedBy).toContain(
      "system-prompt-changed",
    );
    expect(evaluateCache({ ...base, toolsetStable: false }).killedBy).toContain("toolset-changed");
    expect(evaluateCache({ ...base, stableLeftPrefix: false }).killedBy).toContain(
      "unstable-left-prefix",
    );
  });

  it("shouldCache is the boolean of cacheable", () => {
    expect(shouldCache({ model: opus, prefixTokens: 8000, expectedReuses: 20 })).toBe(true);
    expect(shouldCache({ model: opus, prefixTokens: 8000, expectedReuses: 1 })).toBe(false);
  });

  it("cacheEconomics reports uncached vs cached spend", () => {
    const econ = cacheEconomics(priceOf(opus), {
      model: opus,
      prefixTokens: 8000,
      expectedReuses: 20,
    });
    expect(econ.uncachedMicros).toBeGreaterThan(econ.cachedMicros);
  });
});
