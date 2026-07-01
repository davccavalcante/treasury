/**
 * Cascade routing: try the cheapest model first and escalate only when a rung's
 * answer is not accepted. This module orders a ladder of candidate models by
 * cost, computes the expected, best, and worst-case spend given per-rung accept
 * probabilities, and truncates the ladder to whatever a budget allows. It is
 * pure planning: no model is called, nothing is random.
 */

import { TreasuryError } from "../errors.js";
import { addMicros, micros, type UsdMicros } from "../money.js";
import { clamp } from "../numeric.js";
import { DEFAULT_PRICE_TABLE } from "../pricing/models.js";
import { costOf } from "../pricing/pricing.js";
import type { ModelId, ModelPrice, TokenUsage } from "../types.js";

/** One rung of the ladder: a model and the usage expected if it runs. */
export interface CascadeStep {
  readonly model: ModelId;
  readonly usage: TokenUsage;
  /** Probability, in [0,1], that this rung's answer is accepted (no escalation). */
  readonly acceptProbability?: number;
}

export interface CascadeInput {
  readonly ladder: readonly CascadeStep[];
  /** Default accept probability for rungs that do not set one. Default 0.7. */
  readonly acceptRate?: number;
  /** Optional hard cap; rungs whose cumulative worst case exceeds it are dropped. */
  readonly budgetMicros?: UsdMicros;
}

export interface CascadeRung {
  readonly model: ModelId;
  readonly costMicros: UsdMicros;
  readonly acceptProbability: number;
  /** Probability the cascade reaches this rung (all cheaper rungs were rejected). */
  readonly reachProbability: number;
}

export interface CascadePlan {
  readonly rungs: readonly CascadeRung[];
  /** Expected micro-USD spend, weighting each rung by the chance it runs. */
  readonly expectedMicros: UsdMicros;
  /** Cost if only the cheapest rung runs. */
  readonly bestCaseMicros: UsdMicros;
  /** Cost if every rung runs (full escalation). */
  readonly worstCaseMicros: UsdMicros;
  /** True when the whole ladder fits under the budget, if one was given. */
  readonly withinBudget: boolean;
  /** Rungs dropped because the budget could not cover full escalation to them. */
  readonly droppedModels: readonly ModelId[];
}

/** Estimate a rung's cost, used as the sort key. */
function rungCost(step: CascadeStep, table: ReadonlyMap<ModelId, ModelPrice>): UsdMicros {
  return costOf(step.usage, step.model, table);
}

/**
 * Plan a cascade. The ladder is sorted cheapest-first by estimated cost; accept
 * probabilities drive the expected-cost weighting; a budget, if given, drops the
 * most expensive rungs that full escalation could not afford.
 */
export function planCascade(
  input: CascadeInput,
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): CascadePlan {
  if (input.ladder.length === 0) {
    throw new TreasuryError("INVALID_PLAN", "Cascade ladder must have at least one rung.");
  }
  const defaultAccept = clamp(input.acceptRate ?? 0.7, 0, 1);

  const priced = input.ladder
    .map((step) => ({
      step,
      cost: rungCost(step, table),
      accept: clamp(step.acceptProbability ?? defaultAccept, 0, 1),
    }))
    .sort((a, b) => a.cost - b.cost);

  // Budget truncation: keep the longest cheapest-first prefix whose cumulative
  // worst-case escalation fits the budget.
  let kept = priced;
  const droppedModels: ModelId[] = [];
  if (input.budgetMicros !== undefined) {
    const budget = input.budgetMicros;
    let running = 0;
    const within: typeof priced = [];
    for (const rung of priced) {
      running += rung.cost;
      if (running <= budget) {
        within.push(rung);
      } else {
        droppedModels.push(rung.step.model);
      }
    }
    kept = within;
  }

  const rungs: CascadeRung[] = [];
  let reach = 1;
  let expected = 0;
  for (const rung of kept) {
    const reachProbability = reach;
    expected += reachProbability * rung.cost;
    rungs.push({
      model: rung.step.model,
      costMicros: rung.cost,
      acceptProbability: rung.accept,
      reachProbability,
    });
    reach *= 1 - rung.accept;
  }

  const bestCaseMicros = rungs.length > 0 ? rungs[0]!.costMicros : micros(0);
  const worstCaseMicros = addMicros(...rungs.map((r) => r.costMicros));
  const expectedMicros = micros(Math.round(expected));
  const withinBudget = droppedModels.length === 0;

  return {
    rungs,
    expectedMicros,
    bestCaseMicros,
    worstCaseMicros,
    withinBudget,
    droppedModels,
  };
}
