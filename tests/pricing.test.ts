import { describe, expect, it } from "vitest";
import { UnknownModelError } from "../src/errors.js";
import { toUsd, usd } from "../src/money.js";
import {
  DEFAULT_MODEL_IDS,
  DEFAULT_PRICE_TABLE,
  estimateCost,
  isPriceTableStale,
  priceOf,
  priceTableAgeDays,
  totalTokens,
  withPrices,
} from "../src/pricing/index.js";
import { asModelId } from "../src/types.js";

describe("pricing", () => {
  it("ships sixteen provider profiles", () => {
    expect(DEFAULT_PRICE_TABLE.size).toBe(16);
    expect(DEFAULT_MODEL_IDS.length).toBe(16);
  });

  it("estimates a plain input+output call", () => {
    // gpt-5-mini: $0.25 in, $2 out per MTok.
    const cost = estimateCost(
      { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      asModelId("gpt-5-mini"),
    );
    expect(toUsd(cost.inputMicros)).toBe(0.25);
    expect(toUsd(cost.outputMicros)).toBe(2);
    expect(toUsd(cost.totalMicros)).toBe(2.25);
    expect(cost.longContext).toBe(false);
  });

  it("bills cached and cache-write tokens at their own rates", () => {
    const cost = estimateCost(
      {
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 1_000_000,
        cacheWriteTokens: 1_000_000,
      },
      asModelId("claude-opus-4.8"),
    );
    // opus cache read $0.50, cache write $6.25 per MTok.
    expect(toUsd(cost.cacheReadMicros)).toBe(0.5);
    expect(toUsd(cost.cacheWriteMicros)).toBe(6.25);
  });

  it("applies the long-context multiplier above the threshold", () => {
    const under = estimateCost(
      { inputTokens: 100_000, outputTokens: 0 },
      asModelId("claude-sonnet-5"),
    );
    const over = estimateCost(
      { inputTokens: 300_000, outputTokens: 0 },
      asModelId("claude-sonnet-5"),
    );
    expect(under.longContext).toBe(false);
    expect(over.longContext).toBe(true);
    // 300k tokens at 2x the $3/MTok rate.
    expect(toUsd(over.inputMicros)).toBeCloseTo((300_000 * 2 * 3) / 1_000_000, 6);
  });

  it("throws on an unknown model", () => {
    expect(() => priceOf(asModelId("nope"))).toThrow(UnknownModelError);
    expect(() => estimateCost({ inputTokens: 1, outputTokens: 1 }, asModelId("nope"))).toThrow(
      UnknownModelError,
    );
  });

  it("overrides prices without mutating the default table", () => {
    const table = withPrices([
      {
        model: asModelId("gpt-5-mini"),
        provider: "openai",
        inputPerMTok: usd(9),
        outputPerMTok: usd(9),
        cacheReadPerMTok: usd(1),
        cacheWritePerMTok: usd(1),
        contextWindow: 400_000,
        cacheMinTokens: 1024,
        cacheTtlSeconds: 3600,
      },
    ]);
    expect(
      toUsd(
        estimateCost({ inputTokens: 1_000_000, outputTokens: 0 }, asModelId("gpt-5-mini"), table)
          .inputMicros,
      ),
    ).toBe(9);
    // Default table is untouched.
    expect(
      toUsd(
        estimateCost({ inputTokens: 1_000_000, outputTokens: 0 }, asModelId("gpt-5-mini"))
          .inputMicros,
      ),
    ).toBe(0.25);
  });

  it("reports the price table age and staleness deterministically", () => {
    const asOf = Date.UTC(2026, 6, 1); // 2026-07-01
    expect(priceTableAgeDays(asOf)).toBe(0);
    expect(priceTableAgeDays(asOf + 100 * 86_400_000)).toBe(100);
    expect(isPriceTableStale(asOf + 30 * 86_400_000)).toBe(false);
    expect(isPriceTableStale(asOf + 91 * 86_400_000)).toBe(true);
  });

  it("counts total tokens across all buckets", () => {
    expect(
      totalTokens({ inputTokens: 1, outputTokens: 2, cachedInputTokens: 3, cacheWriteTokens: 4 }),
    ).toBe(10);
  });
});
