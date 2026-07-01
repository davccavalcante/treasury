/**
 * Money is represented as an integer number of micro-USD (1 USD = 1_000_000
 * micro-USD). Provider prices are quoted per million tokens, so working in
 * micro-USD keeps every cost an exact integer and makes summation associative
 * and drift-free, the way financial code must be. Never store a dollar amount
 * as a bare float and add floats together; convert to micros first.
 */

/** Branded integer micro-USD amount. */
export type UsdMicros = number & { readonly __brand: "UsdMicros" };

/** Micro-USD in one whole US dollar. */
export const MICROS_PER_USD = 1_000_000;

/** Tokens priced per this many, the industry convention (per million tokens). */
export const TOKENS_PER_PRICE_UNIT = 1_000_000;

/** Build a micro-USD amount from a dollar figure, rounding to the nearest micro. */
export function usd(dollars: number): UsdMicros {
  return Math.round(dollars * MICROS_PER_USD) as UsdMicros;
}

/** Build a micro-USD amount from an already-integer micro figure. */
export function micros(value: number): UsdMicros {
  return Math.round(value) as UsdMicros;
}

/** Convert micro-USD back into a floating dollar amount for display or export. */
export function toUsd(value: UsdMicros): number {
  return value / MICROS_PER_USD;
}

/** Add micro-USD amounts. */
export function addMicros(...values: readonly UsdMicros[]): UsdMicros {
  let total = 0;
  for (const value of values) total += value;
  return total as UsdMicros;
}

/** Subtract b from a in micro-USD. */
export function subMicros(a: UsdMicros, b: UsdMicros): UsdMicros {
  return (a - b) as UsdMicros;
}

/**
 * Cost of `tokens` at `pricePerMTokMicros` (micro-USD per million tokens),
 * rounded to the nearest micro-USD. The single float multiply is rounded to an
 * integer immediately, so downstream sums stay exact.
 */
export function costOfTokens(tokens: number, pricePerMTokMicros: number): UsdMicros {
  return Math.round((tokens * pricePerMTokMicros) / TOKENS_PER_PRICE_UNIT) as UsdMicros;
}

/** Format a micro-USD amount as a USD string with up to `maxDigits` decimals. */
export function formatUsd(value: UsdMicros, maxDigits = 6): string {
  const dollars = toUsd(value);
  const fixed = dollars.toFixed(maxDigits);
  const trimmed = fixed.replace(/\.?0+$/, "");
  return `$${trimmed === "" || trimmed === "-" ? "0" : trimmed}`;
}
