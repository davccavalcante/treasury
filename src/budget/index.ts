/**
 * `@takk/treasury/budget`: hard per-request, per-task, and per-day spend caps
 * with pre-flight authorization and depletion events.
 */

export {
  type AuthorizeResult,
  BudgetLedger,
  type BudgetLedgerOptions,
  type BudgetLimits,
  type BudgetScope,
  type BudgetUsd,
  budgetFromUsd,
  type DepletionEvent,
  type DepletionListener,
  dayKey,
  type SpendScope,
} from "./budget.js";
