import { describe, expect, it } from "vitest";
import {
  breakEvenReuses,
  createTreasury,
  DEFAULT_PRICE_TABLE,
  estimateCost,
  evaluateCache,
  forecast,
  planCascade,
  priceOf,
  shouldCache,
  toUsd,
} from "../src/edge/index.js";
import { asModelId } from "../src/types.js";

describe("edge surface", () => {
  it("re-exports the deterministic calculation surface", () => {
    expect(typeof createTreasury).toBe("function");
    expect(typeof forecast).toBe("function");
    expect(typeof planCascade).toBe("function");
    expect(typeof evaluateCache).toBe("function");
    expect(typeof shouldCache).toBe("function");
    expect(typeof breakEvenReuses).toBe("function");
    expect(DEFAULT_PRICE_TABLE.size).toBe(16);
  });

  it("computes a cost identical to the root export", () => {
    const cost = estimateCost({ inputTokens: 1_000_000, outputTokens: 0 }, asModelId("gpt-5-mini"));
    expect(toUsd(cost.totalMicros)).toBe(0.25);
    expect(priceOf(asModelId("gpt-5-mini")).provider).toBe("openai");
  });
});
