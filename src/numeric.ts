/**
 * Small, dependency-free numeric helpers. Kept deterministic and integer-safe so
 * cost math never drifts across platforms.
 */

/** Clamp a value into the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Round a number to `digits` decimal places using round-half-up. */
export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Sum an array of finite numbers, returning 0 for an empty array. */
export function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/** Assert a value is a finite, non-negative integer, or throw a TypeError. */
export function assertNonNegativeInt(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative integer, received ${value}.`);
  }
  return value;
}

/** Ceil that treats a non-finite quotient as Infinity rather than NaN. */
export function safeCeil(value: number): number {
  if (!Number.isFinite(value)) return Number.POSITIVE_INFINITY;
  return Math.ceil(value);
}
