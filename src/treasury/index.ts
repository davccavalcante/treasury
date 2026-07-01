/**
 * `@takk/treasury/treasury`: the Treasury facade, the financial controller that
 * composes pricing, budgets, forecasting, prefix-cache planning, and cascade
 * routing into one object.
 */

export {
  createTreasury,
  type RecordResult,
  type SimulateResult,
  Treasury,
  type TreasuryOptions,
} from "./treasury.js";
