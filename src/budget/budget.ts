/**
 * Hard budget caps for agent spend, enforced before a call runs. A ledger holds
 * per-task and per-day running totals; `authorize` is a pre-flight check that
 * never mutates, and `record` commits an actual spend and fires a depletion
 * event when a cap is crossed. The clock is injectable so day boundaries and
 * tests are deterministic.
 */

import { addMicros, micros, subMicros, type UsdMicros, usd } from "../money.js";
import type { Clock } from "../types.js";

/** Which cap a decision or event refers to. */
export type BudgetScope = "request" | "task" | "day";

/** Budget caps in micro-USD. Any omitted cap is unlimited. */
export interface BudgetLimits {
  readonly perRequestMicros?: UsdMicros;
  readonly perTaskMicros?: UsdMicros;
  readonly perDayMicros?: UsdMicros;
}

/** Human-facing budget caps in whole US dollars. */
export interface BudgetUsd {
  readonly perRequest?: number;
  readonly perTask?: number;
  readonly perDay?: number;
}

/** Build micro-USD limits from a dollar-denominated budget. */
export function budgetFromUsd(budget: BudgetUsd): BudgetLimits {
  const limits: {
    perRequestMicros?: UsdMicros;
    perTaskMicros?: UsdMicros;
    perDayMicros?: UsdMicros;
  } = {};
  if (budget.perRequest !== undefined) limits.perRequestMicros = usd(budget.perRequest);
  if (budget.perTask !== undefined) limits.perTaskMicros = usd(budget.perTask);
  if (budget.perDay !== undefined) limits.perDayMicros = usd(budget.perDay);
  return limits;
}

/** The outcome of an authorization check. */
export interface AuthorizeResult {
  readonly allowed: boolean;
  /** The first cap that would be breached, if any. */
  readonly breachedScope?: BudgetScope;
  /** Micro-USD still available under the tightest binding cap. */
  readonly remainingMicros: UsdMicros;
  /** The estimate that was checked. */
  readonly estimateMicros: UsdMicros;
}

/** Fired when a recorded spend crosses a cap. */
export interface DepletionEvent {
  readonly scope: BudgetScope;
  readonly limitMicros: UsdMicros;
  readonly spentMicros: UsdMicros;
  readonly overageMicros: UsdMicros;
  readonly taskId?: string;
  readonly day: string;
}

export type DepletionListener = (event: DepletionEvent) => void;

export interface BudgetLedgerOptions {
  readonly limits?: BudgetLimits;
  readonly clock?: Clock;
  readonly onDepleted?: DepletionListener;
}

export interface SpendScope {
  readonly taskId?: string;
  readonly now?: number;
}

const UNLIMITED = micros(Number.POSITIVE_INFINITY);

/** UTC day key (YYYY-MM-DD) for a millisecond timestamp. */
export function dayKey(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

export class BudgetLedger {
  private readonly limits: BudgetLimits;
  private readonly clock: Clock;
  private readonly listener: DepletionListener | undefined;
  private readonly perTask = new Map<string, UsdMicros>();
  private readonly perDay = new Map<string, UsdMicros>();
  private readonly depleted = new Set<string>();

  constructor(options: BudgetLedgerOptions = {}) {
    this.limits = options.limits ?? {};
    this.clock = options.clock ?? (() => Date.now());
    this.listener = options.onDepleted;
  }

  private taskSpent(taskId: string | undefined): UsdMicros {
    if (taskId === undefined) return micros(0);
    return this.perTask.get(taskId) ?? micros(0);
  }

  private daySpent(day: string): UsdMicros {
    return this.perDay.get(day) ?? micros(0);
  }

  /**
   * Pre-flight check: would spending `estimateMicros` keep every cap intact?
   * Returns the tightest binding cap's remaining headroom. Never mutates state.
   */
  authorize(estimateMicros: UsdMicros, scope: SpendScope = {}): AuthorizeResult {
    const now = scope.now ?? this.clock();
    const day = dayKey(now);

    const checks: Array<{ scope: BudgetScope; limit: UsdMicros; already: UsdMicros }> = [];
    if (this.limits.perRequestMicros !== undefined) {
      checks.push({ scope: "request", limit: this.limits.perRequestMicros, already: micros(0) });
    }
    if (this.limits.perTaskMicros !== undefined) {
      checks.push({
        scope: "task",
        limit: this.limits.perTaskMicros,
        already: this.taskSpent(scope.taskId),
      });
    }
    if (this.limits.perDayMicros !== undefined) {
      checks.push({ scope: "day", limit: this.limits.perDayMicros, already: this.daySpent(day) });
    }

    let remaining = UNLIMITED;
    let breachedScope: BudgetScope | undefined;
    for (const check of checks) {
      const headroom = subMicros(check.limit, check.already);
      if (headroom < remaining) remaining = headroom;
      if (estimateMicros > headroom && breachedScope === undefined) {
        breachedScope = check.scope;
      }
    }

    const remainingMicros =
      remaining === UNLIMITED ? UNLIMITED : (Math.max(0, remaining) as UsdMicros);
    return breachedScope === undefined
      ? { allowed: true, remainingMicros, estimateMicros }
      : { allowed: false, breachedScope, remainingMicros, estimateMicros };
  }

  /** Commit an actual spend to the task and day ledgers, firing depletion events. */
  record(actualMicros: UsdMicros, scope: SpendScope = {}): void {
    const now = scope.now ?? this.clock();
    const day = dayKey(now);

    if (scope.taskId !== undefined) {
      const next = addMicros(this.taskSpent(scope.taskId), actualMicros);
      this.perTask.set(scope.taskId, next);
      this.maybeDeplete("task", this.limits.perTaskMicros, next, day, scope.taskId);
    }
    const dayNext = addMicros(this.daySpent(day), actualMicros);
    this.perDay.set(day, dayNext);
    this.maybeDeplete("day", this.limits.perDayMicros, dayNext, day, scope.taskId);
  }

  private maybeDeplete(
    scope: BudgetScope,
    limit: UsdMicros | undefined,
    spent: UsdMicros,
    day: string,
    taskId: string | undefined,
  ): void {
    if (limit === undefined || spent < limit) return;
    const key = `${scope}:${scope === "task" ? taskId : day}`;
    if (this.depleted.has(key)) return;
    this.depleted.add(key);
    if (!this.listener) return;
    const event: DepletionEvent = {
      scope,
      limitMicros: limit,
      spentMicros: spent,
      overageMicros: subMicros(spent, limit),
      day,
      ...(taskId !== undefined ? { taskId } : {}),
    };
    this.listener(event);
  }

  /** Micro-USD spent so far in the given scope. */
  spent(scope: SpendScope = {}): { taskMicros: UsdMicros; dayMicros: UsdMicros } {
    const now = scope.now ?? this.clock();
    return {
      taskMicros: this.taskSpent(scope.taskId),
      dayMicros: this.daySpent(dayKey(now)),
    };
  }

  /** Clear all running totals and depletion flags. */
  reset(): void {
    this.perTask.clear();
    this.perDay.clear();
    this.depleted.clear();
  }
}
