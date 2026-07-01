/**
 * Typed error surface for Treasury. Every thrown error carries a stable string
 * code so callers and the CLI can branch on the failure without string-matching
 * the message.
 */

export type TreasuryErrorCode =
  | "UNKNOWN_MODEL"
  | "INVALID_USAGE"
  | "INVALID_BUDGET"
  | "INVALID_PLAN"
  | "INVALID_PROFILE"
  | "BUDGET_EXCEEDED"
  | "INVALID_INPUT";

/** Base error for every failure raised by this package. */
export class TreasuryError extends Error {
  readonly code: TreasuryErrorCode;

  constructor(code: TreasuryErrorCode, message: string) {
    super(message);
    this.name = "TreasuryError";
    this.code = code;
    Object.setPrototypeOf(this, TreasuryError.prototype);
  }
}

/** Thrown when a model id is not present in the active price table. */
export class UnknownModelError extends TreasuryError {
  readonly model: string;

  constructor(model: string) {
    super(
      "UNKNOWN_MODEL",
      `Unknown model "${model}". Register it in the price table or pass a matching profile.`,
    );
    this.name = "UnknownModelError";
    this.model = model;
    Object.setPrototypeOf(this, UnknownModelError.prototype);
  }
}

/** Thrown when a spend would breach a hard budget cap. Carries the scope. */
export class BudgetExceededError extends TreasuryError {
  readonly scope: string;
  readonly limitMicros: number;
  readonly attemptedMicros: number;

  constructor(scope: string, limitMicros: number, attemptedMicros: number) {
    super(
      "BUDGET_EXCEEDED",
      `Budget "${scope}" would be exceeded: ${attemptedMicros} micro-USD requested against a ${limitMicros} micro-USD cap.`,
    );
    this.name = "BudgetExceededError";
    this.scope = scope;
    this.limitMicros = limitMicros;
    this.attemptedMicros = attemptedMicros;
    Object.setPrototypeOf(this, BudgetExceededError.prototype);
  }
}
