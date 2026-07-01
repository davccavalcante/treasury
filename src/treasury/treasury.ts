/**
 * The Treasury facade: the financial controller of an agent swarm. It wraps a
 * price table and a budget ledger, and exposes the whole discipline in one
 * object: estimate a call, forecast an arrangement, authorize a spend against
 * hard caps before it happens, record what was actually spent, decide whether a
 * prefix is worth caching, and plan a cheapest-first cascade. Deterministic, no
 * network; a clock is injectable for reproducible day boundaries and tests.
 */

import {
  type AuthorizeResult,
  BudgetLedger,
  type BudgetUsd,
  budgetFromUsd,
  type DepletionListener,
  type SpendScope,
} from "../budget/budget.js";
import { type CascadeInput, type CascadePlan, planCascade } from "../cascade/cascade.js";
import {
  type ForecastOptions,
  type ForecastPlan,
  type ForecastResult,
  forecast as forecastPlan,
} from "../forecast/forecast.js";
import type { UsdMicros } from "../money.js";
import {
  type CacheContext,
  type CacheDecision,
  evaluateCache,
} from "../prefixcache/prefixcache.js";
import { DEFAULT_PRICE_TABLE } from "../pricing/models.js";
import { estimateCost, priceOf } from "../pricing/pricing.js";
import type { Clock, CostBreakdown, ModelId, ModelPrice, TokenUsage } from "../types.js";

export interface TreasuryOptions {
  readonly table?: ReadonlyMap<ModelId, ModelPrice>;
  readonly budget?: BudgetUsd;
  readonly clock?: Clock;
  readonly onDepleted?: DepletionListener;
}

/** Result of recording an actual spend. */
export interface RecordResult {
  readonly breakdown: CostBreakdown;
  readonly costMicros: UsdMicros;
}

/** Result of a dry run: what it would cost and whether the budget allows it. */
export interface SimulateResult {
  readonly forecast: ForecastResult;
  readonly authorization: AuthorizeResult;
}

export class Treasury {
  readonly ledger: BudgetLedger;
  private readonly table: ReadonlyMap<ModelId, ModelPrice>;

  constructor(options: TreasuryOptions = {}) {
    this.table = options.table ?? DEFAULT_PRICE_TABLE;
    this.ledger = new BudgetLedger({
      ...(options.budget !== undefined ? { limits: budgetFromUsd(options.budget) } : {}),
      ...(options.clock !== undefined ? { clock: options.clock } : {}),
      ...(options.onDepleted !== undefined ? { onDepleted: options.onDepleted } : {}),
    });
  }

  /** The active price profile for a model. */
  price(model: ModelId): ModelPrice {
    return priceOf(model, this.table);
  }

  /** Itemise the cost of a single model call. */
  estimate(usage: TokenUsage, model: ModelId): CostBreakdown {
    return estimateCost(usage, model, this.table);
  }

  /** Forecast the cost of an arrangement before running it. */
  forecast(plan: ForecastPlan, options: Omit<ForecastOptions, "table"> = {}): ForecastResult {
    return forecastPlan(plan, { ...options, table: this.table });
  }

  /** Pre-flight check that a spend fits every budget cap, without recording it. */
  authorize(estimateMicros: UsdMicros, scope: SpendScope = {}): AuthorizeResult {
    return this.ledger.authorize(estimateMicros, scope);
  }

  /** Dry run: forecast an arrangement and check it against the budget. */
  simulate(plan: ForecastPlan, scope: SpendScope = {}): SimulateResult {
    const result = this.forecast(plan);
    return { forecast: result, authorization: this.ledger.authorize(result.totalMicros, scope) };
  }

  /** Record an actual spend, updating the ledger and firing depletion events. */
  record(usage: TokenUsage, model: ModelId, scope: SpendScope = {}): RecordResult {
    const breakdown = this.estimate(usage, model);
    this.ledger.record(breakdown.totalMicros, scope);
    return { breakdown, costMicros: breakdown.totalMicros };
  }

  /** Decide whether a prefix is worth caching (never recommends a losing write). */
  cache(context: CacheContext): CacheDecision {
    return evaluateCache(context, this.table);
  }

  /** Plan a cheapest-first cascade over a ladder of candidate models. */
  plan(input: CascadeInput): CascadePlan {
    return planCascade(input, this.table);
  }

  /** Current spend snapshot for the scope, in micro-USD. */
  report(scope: SpendScope = {}): { taskMicros: UsdMicros; dayMicros: UsdMicros } {
    return this.ledger.spent(scope);
  }
}

/** Construct a Treasury. */
export function createTreasury(options: TreasuryOptions = {}): Treasury {
  return new Treasury(options);
}
