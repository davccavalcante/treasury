import { describe, expect, it } from "vitest";
import { assertNonNegativeInt, clamp, roundTo, safeCeil, sum } from "../src/numeric.js";

describe("numeric", () => {
  it("clamps into range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it("rounds to digits", () => {
    expect(roundTo(1.25, 1)).toBe(1.3);
    expect(roundTo(1.24, 1)).toBe(1.2);
    expect(roundTo(1.2345, 2)).toBe(1.23);
  });

  it("sums arrays including the empty case", () => {
    expect(sum([])).toBe(0);
    expect(sum([1, 2, 3])).toBe(6);
  });

  it("asserts non-negative integers", () => {
    expect(assertNonNegativeInt(3, "x")).toBe(3);
    expect(() => assertNonNegativeInt(-1, "x")).toThrow(TypeError);
    expect(() => assertNonNegativeInt(1.5, "x")).toThrow(TypeError);
  });

  it("safeCeil returns Infinity for non-finite quotients", () => {
    expect(safeCeil(2.1)).toBe(3);
    expect(safeCeil(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
  });
});
