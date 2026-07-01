import { describe, expect, it } from "vitest";
import {
  addMicros,
  costOfTokens,
  formatUsd,
  MICROS_PER_USD,
  micros,
  subMicros,
  toUsd,
  usd,
} from "../src/money.js";

describe("money", () => {
  it("converts dollars to micro-USD and back", () => {
    expect(usd(1)).toBe(MICROS_PER_USD);
    expect(usd(0.000_001)).toBe(1);
    expect(toUsd(usd(2.5))).toBe(2.5);
  });

  it("rounds to the nearest micro", () => {
    expect(usd(0.000_000_4)).toBe(0);
    expect(usd(0.000_000_5)).toBe(1);
  });

  it("adds and subtracts exactly", () => {
    expect(addMicros(usd(0.1), usd(0.2))).toBe(usd(0.3));
    expect(subMicros(usd(1), usd(0.25))).toBe(usd(0.75));
  });

  it("costs tokens at a per-million rate", () => {
    // $3 / MTok on 1,000,000 tokens is exactly $3.
    expect(costOfTokens(1_000_000, usd(3))).toBe(usd(3));
    // 500 tokens at $2 / MTok is $0.001.
    expect(costOfTokens(500, usd(2))).toBe(usd(0.001));
  });

  it("summing rounded micros never drifts", () => {
    let total = micros(0);
    for (let i = 0; i < 10; i += 1) total = addMicros(total, usd(0.1));
    expect(total).toBe(usd(1));
  });

  it("formats trimmed dollar strings", () => {
    expect(formatUsd(usd(0))).toBe("$0");
    expect(formatUsd(usd(1.5))).toBe("$1.5");
    expect(formatUsd(usd(0.002))).toBe("$0.002");
  });
});
