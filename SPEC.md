# @takk/treasury - Technical Specification

**Version:** 1.0.0
**Status:** Stable
**License:** Apache-2.0

This document is the binding contract between `@takk/treasury` and its consumers. Behavior described here is covered by SemVer: breaking changes require a major version bump and a deprecation cycle (see [SEMVER POLICY](#52-semver-policy)).

---

## 1. Purpose

Treasury is a universal, zero-runtime-dependency library and CLI that governs the cost of Massive Intelligence (IM) agent orchestration, treating money as an exact integer quantity and every provider as a static price profile you supply, so that a swarm of model calls stays inside hard budgets you can inspect, on infrastructure you control. It does this by, transparently:

- **Pricing** any model call from a static provider profile: input, output, cached-read, and cache-write rates, plus the prefix-cache and long-context economics, all quoted in integer micro-USD.
- **Forecasting** an arrangement before a single call runs: an ordered list of model calls with declared token usage priced to an exact total, a symmetric confidence band, a per-step and per-model breakdown, and aggregate token counts.
- **Enforcing** hard per-request, per-task, and per-day budgets with a pre-flight `authorize` that never mutates and a `record` that commits and fires a one-shot depletion event when a cap is crossed.
- **Planning** prefix-cache writes with a break-even formula and nine explicit, inspectable cache-kill rules, guaranteeing an unprofitable write is never recommended.
- **Routing** a cascade cheapest-first, weighting expected spend by caller-supplied accept probabilities, reporting best and worst case, and truncating the ladder to what a budget allows.
- **Composing** all of the above into a single Treasury facade, the financial controller of an agent swarm.

It is library-shaped, not service-shaped. There is no central server, no SaaS dependency, no SDK lock-in. The core never speaks a provider API and never fetches a price over the network; every calculation is deterministic over data the caller supplies, which keeps it node-free and runnable in Node, edge runtimes, and the browser. It is the open cost-governance layer for Massive Intelligence (IM) systems.

---

## 2. Public surface

### 2.1 Entry points

The package ships ten functional subpath exports plus `./package.json`, each with separate `import` (ESM) and `require` (CJS) conditions and matching `.d.ts` / `.d.cts` files:

| Subpath | Use |
|---|---|
| `.` | The full toolkit barrel: money and shared types, pricing, budgets, forecasting, prefix-cache planning, cascade routing, the Treasury facade, the MCP surface, and the error model |
| `./pricing` | `DEFAULT_PRICE_TABLE`, `DEFAULT_MODEL_IDS`, `PRICE_TABLE_AS_OF`, `PRICE_TABLE_MAX_AGE_DAYS`, `priceTableAgeDays`, `isPriceTableStale`, `withPrices`, `priceOf`, `estimateCost`, `costOf`, `sumBreakdowns`, `totalTokens` |
| `./budget` | `BudgetLedger`, `budgetFromUsd`, `dayKey`, and the budget types (`BudgetLimits`, `BudgetUsd`, `BudgetScope`, `SpendScope`, `AuthorizeResult`, `DepletionEvent`, `DepletionListener`, `BudgetLedgerOptions`) |
| `./forecast` | `forecast`, `ForecastPlan`, `ForecastStep`, `ForecastResult`, `ForecastStepResult`, `ForecastTokens`, `ForecastOptions` |
| `./prefixcache` | `breakEvenReuses`, `cacheEconomics`, `evaluateCache`, `shouldCache`, `CACHE_KILL_RULES`, `CACHE_KILL_RULE_COUNT`, and the cache types (`CacheContext`, `CacheEconomics`, `CacheDecision`, `CacheKillRule`) |
| `./cascade` | `planCascade`, `CascadeInput`, `CascadeStep`, `CascadePlan`, `CascadeRung` |
| `./treasury` | `Treasury`, `createTreasury`, `TreasuryOptions`, `RecordResult`, `SimulateResult` |
| `./mcp` | `createForecastTool`, `createBudgetTool`, `createCacheTool`, `createPricingResource`, `createTreasuryTools`, `McpTool`, `McpResource` |
| `./edge` | The node-free core, re-exported for edge runtimes and the browser |
| `./node` | `readJsonFile`, `writeJsonFile`, the only Node-only entry (touches `node:fs`) |
| `./package.json` | Manifest access for tooling |

A `treasury` binary is exposed via `package.json#bin -> ./dist/cli/index.js`.

### 2.2 Money and shared types

Money is an integer number of micro-USD. Every cost is exact and every sum is drift-free.

```ts
type UsdMicros = number & { readonly __brand: "UsdMicros" };
const MICROS_PER_USD = 1_000_000;
const TOKENS_PER_PRICE_UNIT = 1_000_000;

function usd(dollars: number): UsdMicros;               // dollars to micros, rounded
function micros(value: number): UsdMicros;              // an already-micro figure, rounded
function toUsd(value: UsdMicros): number;               // micros back to a float dollar amount
function addMicros(...values: readonly UsdMicros[]): UsdMicros;
function subMicros(a: UsdMicros, b: UsdMicros): UsdMicros;
function costOfTokens(tokens: number, pricePerMTokMicros: number): UsdMicros;
function formatUsd(value: UsdMicros, maxDigits?: number): string;   // "$0.001234"
```

Numeric helpers (`./` root): `clamp(value, min, max)`, `roundTo(value, digits)`, `sum(values)`, `safeCeil(value)` (a non-finite quotient becomes `Infinity`, never `NaN`).

```ts
type ModelId = string & { readonly __brand: "ModelId" };
function asModelId(value: string): ModelId;   // brands a string, no validation

type Clock = () => number;                     // epoch milliseconds, injectable for tests

interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens?: number;   // served from the prefix cache (cache-read rate); default 0
  readonly cacheWriteTokens?: number;    // written into the cache this call (cache-write rate); default 0
}

interface ModelPrice {
  readonly model: ModelId;
  readonly provider: string;
  readonly inputPerMTok: number;         // micro-USD per million tokens
  readonly outputPerMTok: number;
  readonly cacheReadPerMTok: number;
  readonly cacheWritePerMTok: number;
  readonly contextWindow: number;
  readonly cacheMinTokens: number;       // minimum prefix length the provider will cache
  readonly cacheTtlSeconds: number;      // prefix-cache time to live, in seconds
  readonly longContextThreshold?: number;   // input footprint above which long-context pricing applies
  readonly longContextMultiplier?: number;  // multiplier on input and output rates above the threshold
}

interface CostBreakdown {
  readonly model: ModelId;
  readonly inputMicros: UsdMicros;
  readonly outputMicros: UsdMicros;
  readonly cacheReadMicros: UsdMicros;
  readonly cacheWriteMicros: UsdMicros;
  readonly totalMicros: UsdMicros;
  readonly longContext: boolean;         // true when long-context pricing was applied
}
```

`ModelId` and `UsdMicros` are branded strings and numbers: distinct at the type level, plain values at runtime.

### 2.3 The Treasury facade

The financial controller. Construct it with a price table and a budget, then estimate, forecast, authorize, record, cache, or plan.

```ts
interface TreasuryOptions {
  readonly table?: ReadonlyMap<ModelId, ModelPrice>;   // defaults to DEFAULT_PRICE_TABLE
  readonly budget?: BudgetUsd;                          // dollar caps, converted to micro-USD limits
  readonly clock?: Clock;                               // defaults to Date.now
  readonly onDepleted?: DepletionListener;              // called once per crossed cap
}

class Treasury {
  readonly ledger: BudgetLedger;
  constructor(options?: TreasuryOptions);
  price(model: ModelId): ModelPrice;
  estimate(usage: TokenUsage, model: ModelId): CostBreakdown;
  forecast(plan: ForecastPlan, options?: Omit<ForecastOptions, "table">): ForecastResult;
  authorize(estimateMicros: UsdMicros, scope?: SpendScope): AuthorizeResult;
  simulate(plan: ForecastPlan, scope?: SpendScope): SimulateResult;   // forecast + authorize, no record
  record(usage: TokenUsage, model: ModelId, scope?: SpendScope): RecordResult;
  cache(context: CacheContext): CacheDecision;
  plan(input: CascadeInput): CascadePlan;
  report(scope?: SpendScope): { taskMicros: UsdMicros; dayMicros: UsdMicros };
}

function createTreasury(options?: TreasuryOptions): Treasury;

interface RecordResult { readonly breakdown: CostBreakdown; readonly costMicros: UsdMicros; }
interface SimulateResult { readonly forecast: ForecastResult; readonly authorization: AuthorizeResult; }
```

### 2.4 Error model

Every failure carries a stable, machine-readable code. Callers branch on `error.code`, never on message text.

```
Error
 └─ TreasuryError  { code: TreasuryErrorCode }
     ├─ UnknownModelError    { model: string }
     └─ BudgetExceededError  { scope, limitMicros, attemptedMicros }
```

| Code | Raised when |
|---|---|
| `UNKNOWN_MODEL` | A model id is not present in the active price table (`UnknownModelError`) |
| `INVALID_USAGE` | A malformed token-usage record |
| `INVALID_BUDGET` | A malformed budget cap |
| `INVALID_PLAN` | A cascade ladder with zero rungs, or an otherwise malformed plan |
| `INVALID_PROFILE` | A malformed price profile |
| `BUDGET_EXCEEDED` | A spend would breach a hard cap (`BudgetExceededError`, carrying scope, limit, and attempted amount) |
| `INVALID_INPUT` | Malformed input to a loader or the CLI (for example a file that is not valid JSON) |

---

## 3. Architecture

```
+-------------------------------------------------+
| Caller code                                     |
| const t = createTreasury({ budget })            |
| const sim = t.simulate(plan, { taskId })        |
| if (sim.authorization.allowed) { ...run... }    |
| t.record(actualUsage, model, { taskId })        |
+-----------------------+-------------------------+
                        | usage + model
                        v
+-------------------------------------------------+
| Treasury facade                                 |
| - price table (pricing): static profiles        |
| - estimateCost: itemised micro-USD breakdown     |
| - forecast: priced arrangement + confidence band |
| - BudgetLedger: authorize (pre-flight) + record  |
|   with per-request / per-task / per-day caps      |
| - evaluateCache: nine kill rules + break-even     |
| - planCascade: cheapest-first + expected spend    |
+-----------------------+-------------------------+
                        | exact micro-USD, deterministic
                        v
                  Caller continues
```

### 3.1 Pricing

`./pricing` owns the price table and cost estimation. `DEFAULT_PRICE_TABLE` is a frozen `ReadonlyMap<ModelId, ModelPrice>` of sixteen provider profiles, reference data as of `PRICE_TABLE_AS_OF = "2026-07-01"`. `priceOf(model, table?)` looks up a profile and throws `UnknownModelError` when absent. `estimateCost(usage, model, table?)` itemises a single call into `CostBreakdown`; `costOf` returns the plain micro-USD total; `sumBreakdowns` folds a set of breakdowns into one total; `totalTokens` sums the four billing buckets of a usage record. `withPrices(overrides, base?)` returns a new table with profiles added or replaced, never mutating the input. The table is never fetched over the network; it is the single source of truth and the calculation is deterministic.

### 3.2 Budget

`./budget` owns the hard-cap enforcement. `BudgetLedger` holds per-task and per-day running totals with optional per-request, per-task, and per-day caps. `authorize(estimateMicros, scope?)` is a pre-flight check that returns the tightest binding cap's remaining headroom and the first cap that would be breached; it never mutates state, so a breaching call is simply never dispatched by the caller. `record(actualMicros, scope?)` commits a real spend to the task and day ledgers. The clock is injectable, and the UTC day boundary (`dayKey`) is deterministic for tests.

### 3.3 Forecast

`./forecast` prices an arrangement before any call runs. `forecast(plan, options?)` takes an ordered list of steps, each a model and its declared `TokenUsage`, and returns the exact micro-USD total, a symmetric confidence band from a declared variance, a per-step and per-model breakdown, and aggregate token counts. It is exact arithmetic over the token estimates the caller supplies, not a random draw and not a tokenizer.

### 3.4 Prefix-cache

`./prefixcache` decides whether caching a stable prompt prefix pays. `breakEvenReuses` computes the minimum reuse count; `cacheEconomics` computes net savings, cached, and uncached spend; `evaluateCache` runs the nine cache-kill rules and returns a `CacheDecision`; `shouldCache` is the boolean guarantee that never returns true for an unprofitable write.

### 3.5 Cascade

`./cascade` plans cheapest-first routing. `planCascade(input, table?)` sorts a ladder by estimated cost, weights expected spend by per-rung accept probabilities, reports best and worst case, and truncates the ladder to whatever a budget allows. It is pure planning: no model is called and nothing is random.

### 3.6 The MCP surface

`./mcp` exposes Treasury as a Model Context Protocol surface with no SDK dependency: three deterministic, node-free tools and one readable resource, all plain objects.

### 3.7 The node surface

`./node` is the only module that touches `node:fs`. `readJsonFile` parses a JSON file (throwing `INVALID_INPUT` on malformed content); `writeJsonFile` serializes atomically, writing to a sibling temp file and renaming over the target so a reader never observes a partial write. The core stays node-free; import this module only when you want disk.

---

## 4. Behavioral contract

### 4.1 The money model

One US dollar is exactly `1_000_000` micro-USD (`MICROS_PER_USD`). All money is an integer `UsdMicros`. Provider rates are quoted per million tokens (`TOKENS_PER_PRICE_UNIT`), so `costOfTokens` performs a single float multiply and rounds to an integer micro-USD immediately, after which every summation is associative and drift-free. A dollar amount is never stored as a bare float and added to another float; it is converted to micros first. `toUsd` and `formatUsd` convert back to a floating dollar figure only at the display and export boundary.

### 4.2 The price table

`DEFAULT_PRICE_TABLE` carries sixteen provider profiles, declared in whole US dollars per million tokens for readability and frozen as micro-USD per million tokens (the unit every calculation uses):

| Provider | Models |
|---|---|
| openai | `gpt-5`, `gpt-5-mini`, `gpt-5-nano` |
| anthropic | `claude-opus-4.8`, `claude-sonnet-5`, `claude-haiku-4.5` |
| google | `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite` |
| deepseek | `deepseek-v3.2`, `deepseek-r1` |
| mistral | `mistral-large-2` |
| xai | `grok-4`, `grok-4-mini` |
| sakana | `fugu`, `fugu-ultra` |

`PRICE_TABLE_AS_OF` is `"2026-07-01"`. The table is reference data and deliberately overridable: pass your own `ReadonlyMap<ModelId, ModelPrice>` to any function, or override single entries with `withPrices`. `DEFAULT_MODEL_IDS` lists every id in the table, sorted for stable iteration. Prices change over time, so staleness is surfaced, not hidden: `priceTableAgeDays(nowEpochMs, asOf?)` returns the table's age in whole days and `isPriceTableStale(nowEpochMs, maxAgeDays?, asOf?)` reports whether it exceeds the horizon (`PRICE_TABLE_MAX_AGE_DAYS = 90`). Both take the time from the caller, so nothing here reads the clock. Treasury never fetches a price over the network.

### 4.3 `estimateCost` semantics

`estimateCost(usage, model, table?)` prices one call across four disjoint token buckets:

- **Input** and **output** tokens are billed at the base `inputPerMTok` and `outputPerMTok` rates, multiplied by the provider's `longContextMultiplier` when long-context pricing applies.
- **Cached input** tokens (`cachedInputTokens`) are billed at the `cacheReadPerMTok` rate.
- **Cache write** tokens (`cacheWriteTokens`) are billed at the `cacheWritePerMTok` rate.

Long-context pricing applies when both `longContextThreshold` and `longContextMultiplier` are declared for the model and the input footprint (`inputTokens + cachedInputTokens + cacheWriteTokens`) exceeds the threshold; the multiplier then scales the input and output rates, and `longContext` is set true in the breakdown. The cache-read and cache-write rates are never scaled by the multiplier. The four buckets never overlap: a token is billed under exactly one of input, output, cache-read, or cache-write. `totalTokens` sums all four buckets; `totalMicros` sums the four itemised amounts.

### 4.4 Budgets

`BudgetLimits` carries optional `perRequestMicros`, `perTaskMicros`, and `perDayMicros` caps; an omitted cap is unlimited. `budgetFromUsd({ perRequest?, perTask?, perDay? })` builds micro-USD limits from a dollar-denominated budget.

- **`authorize(estimateMicros, scope?)`** is a pure pre-flight check. It computes headroom under every declared cap, returns `allowed`, the first `breachedScope` if any, the tightest binding cap's `remainingMicros`, and the `estimateMicros` it checked. It **never mutates** the ledger.
- **`record(actualMicros, scope?)`** commits a real spend to the task ledger (when a `taskId` is given) and always to the day ledger. When a recorded total reaches or crosses a cap for the first time, it fires **one** `DepletionEvent` per crossed cap per scope key: a depletion is one-shot, tracked by a `scope:key` set, so crossing the same cap again does not re-fire.
- The **day boundary** is UTC. `dayKey(epochMs)` is the `YYYY-MM-DD` slice of the ISO timestamp; the `Clock` is injectable, so day rollover and tests are deterministic. `SpendScope` carries an optional `taskId` and an optional `now` override.

A `DepletionEvent` reports the `scope` (`request`, `task`, or `day`), the `limitMicros`, the `spentMicros`, the `overageMicros`, the `day`, and the `taskId` when the scope is a task.

### 4.5 Forecast

`ForecastPlan` is an ordered list of `ForecastStep` (`model`, `usage`, optional `label`). `forecast(plan, options?)` returns a `ForecastResult`:

- `totalMicros`: the exact sum of every step's breakdown total.
- `lowMicros` / `highMicros`: a **symmetric** confidence band, `total * (1 - variance)` and `total * (1 + variance)`, from a declared `variance` clamped into `[0, 1]` (default `0.15`, plus or minus 15%). The band is a declared variance, not a random draw.
- `steps`: a per-step `ForecastStepResult` (`label?`, `model`, `breakdown`).
- `perModel`: a `ReadonlyMap<ModelId, UsdMicros>` of spend aggregated by model.
- `tokens`: a `ForecastTokens` total (`input`, `output`, `cachedInput`, `cacheWrite`, `total`).

The forecast is exact arithmetic over the token estimates the caller supplies. Treasury does not tokenize text; the caller declares the token usage.

### 4.6 Prefix-cache

`breakEvenReuses(price, prefixTokens)` is `ceil(writePremium / perCallSaving)`, where `perCallSaving = costOfTokens(prefixTokens, inputPerMTok) - costOfTokens(prefixTokens, cacheReadPerMTok)` and `writePremium = costOfTokens(prefixTokens, cacheWritePerMTok)`. When the provider offers no read discount (`perCallSaving <= 0`), the result is `Infinity`: caching can never pay.

`cacheEconomics(price, context)` returns the break-even count, the net savings across the expected reuses (may be negative), the uncached spend (input rate every call), and the cached spend (one write plus a discounted read every call).

The **nine cache-kill rules**, each an inspectable predicate that vetoes a cache write when it fires:

| Id | Fires when |
|---|---|
| `below-min-tokens` | the prefix is shorter than the provider's `cacheMinTokens` |
| `no-provider-cache` | the provider offers no read discount (`cacheReadPerMTok >= inputPerMTok`) |
| `non-deterministic-prefix` | the prefix content varies between calls |
| `system-prompt-changed` | the system prompt is not stable across calls |
| `toolset-changed` | the tool or function set changes between calls |
| `unstable-left-prefix` | a volatile token precedes the cacheable region |
| `ttl-expired` | the prefix would have expired from the cache before reuse |
| `below-break-even` | the expected reuses are below the break-even count |
| `unprofitable-write` | the net savings across the expected reuses are not positive |

`CACHE_KILL_RULE_COUNT` surfaces the count so the "nine rules" invariant is testable. `evaluateCache(context, table?)` returns a `CacheDecision` (`model`, `cacheable`, `killedBy`, `economics`), where `cacheable` is true only when no rule fired. `shouldCache(context, table?)` is the boolean form. The final two rules guarantee `shouldCache` never returns true for an unprofitable write.

`CacheContext` fields default to the safe assumption: `deterministicPrefix`, `systemPromptStable`, `toolsetStable`, and `stableLeftPrefix` default to true, and `secondsSinceWrite` defaults to 0.

### 4.7 Cascade

`planCascade(input, table?)` orders a ladder of `CascadeStep` (`model`, `usage`, optional `acceptProbability`) **cheapest-first** by estimated cost. With per-rung accept probabilities (or the input's `acceptRate`, default `0.7`, clamped into `[0, 1]`), it computes the `reachProbability` of each rung (the product of prior rejections) and the `expectedMicros` spend as the sum of each rung's cost weighted by the chance the cascade reaches it. It reports `bestCaseMicros` (only the cheapest rung runs), `worstCaseMicros` (full escalation), `withinBudget`, and `droppedModels`. When a `budgetMicros` cap is given, it keeps the longest cheapest-first prefix whose cumulative worst-case escalation fits the budget and drops the rest. An empty ladder throws `INVALID_PLAN`.

### 4.8 MCP tools and resource

`./mcp` returns plain, SDK-free descriptors. `McpTool` carries a `name`, `description`, `inputSchema` (JSON Schema), and a deterministic `handler`; `McpResource` carries a `uri`, `name`, `description`, `mimeType`, and a `read`.

| Factory | Produces |
|---|---|
| `createForecastTool(table?)` | `treasury_forecast`: forecast the USD cost of an arrangement; returns `totalUsd`, `lowUsd`, `highUsd`, `tokens` |
| `createBudgetTool()` | `treasury_budget`: check a proposed USD spend against per-request, per-task, and per-day caps; returns `allowed`, `breachedScope`, `remainingUsd` |
| `createCacheTool(table?)` | `treasury_cache`: decide whether caching a prefix is safe and profitable; returns `cacheable`, `killedBy`, `breakEvenReuses`, `netSavingsUsd` |
| `createPricingResource(table?)` | the `treasury://pricing` resource, `application/json`, serving the active price profiles |
| `createTreasuryTools(table?)` | all three tools plus the pricing resource in one call |

Every handler is deterministic and node-free. Tool inputs and outputs are expressed in whole US dollars for the model's convenience; the internal arithmetic stays in micro-USD.

### 4.9 The node fs surface

`readJsonFile<T>(path)` reads and parses a JSON file, throwing `TreasuryError("INVALID_INPUT", ...)` on malformed content. `writeJsonFile(path, value)` writes atomically: it creates the parent directory, serializes to a sibling `<target>.<pid>.tmp` file, then renames it over the target, so a concurrent reader never observes a half-written file.

---

## 5. Stability promise

### 5.1 What counts as the public API

For 1.0.0 onward:

- Every name exported from the root and from each subpath export.
- Every type, interface, class shape, function signature, and discriminated-union variant reachable from those exports.
- The shape of `TokenUsage`, `ModelPrice`, `CostBreakdown`, `ForecastResult`, `CacheDecision`, `CascadePlan`, `AuthorizeResult`, `DepletionEvent`, and every option and result type.
- The money model: `UsdMicros` as integer micro-USD, `MICROS_PER_USD`, `TOKENS_PER_PRICE_UNIT`, and the semantics of `estimateCost`, `forecast`, `evaluateCache`, `planCascade`, and the `BudgetLedger`.
- The set and ids of the nine cache-kill rules.
- The CLI commands, flags, and exit codes of `treasury`.

Not part of the public API:

- Anything inside `src/` that is not re-exported from a public entry point.
- The exact numeric rates in `DEFAULT_PRICE_TABLE` (reference data; `PRICE_TABLE_AS_OF` and `withPrices` are the stable seam, the rates themselves are not covered by SemVer and may be refreshed in a minor release).
- The format of any human-readable CLI output text.

### 5.2 SemVer policy

| Change | Bump |
|---|---|
| Bug fix, internal refactor, doc-only, a price-table refresh | patch (`1.0.0 -> 1.0.1`) |
| New export, new optional field, new entry point, a new provider profile | minor (`1.0.0 -> 1.1.0`) |
| Renaming/removing an export, signature change, a change to the money model or a rule id, CLI flag or exit-code removal | major (`1.0.0 -> 2.0.0`) |

### 5.3 Deprecation policy

Breaking a public API requires:

1. **Announce** the deprecation in a minor release of the current major: add `@deprecated` JSDoc on the export.
2. **Ship** the deprecated API for at least one further minor of the same major. Consumers must always have a non-deprecated path.
3. **Remove** only in the next major release, accompanied by a `MIGRATING.md` with a migration recipe.

Security-driven exceptions ship in the next patch across all supported majors with a `### Security` CHANGELOG entry.

### 5.4 License and provenance invariants

- License stays Apache-2.0 within a major.
- `NOTICE` is preserved verbatim in the tarball.
- Every release is published with `--provenance` (SLSA attestation by GitHub Actions). Consumers can verify via `npm view @takk/treasury@<version> --json | jq .dist.attestations`.

---

## 6. CLI

The `treasury` binary is an offline cost simulator over a JSON plan or context file. It carries no provider credentials and makes no network calls; every command is deterministic.

### 6.1 `forecast <plan.json>`

Forecasts the USD cost of an arrangement of model calls and prints the total, the confidence band, the token totals, and the per-model spend.

### 6.2 `simulate <plan.json>`

Forecasts, then checks the total against a budget. Options: `--per-request <usd>`, `--per-task <usd>`, `--per-day <usd>`. Exits `30` when a cap is exceeded.

### 6.3 `price <model>`

Prints the price profile for one model (input, output, cache-read, cache-write rates, and context window).

### 6.4 `models`

Lists every model in the price table with its input and output rates, headed by `PRICE_TABLE_AS_OF`.

### 6.5 `cache <context.json>`

Decides whether a prompt prefix is worth caching and prints the break-even reuses, the net savings, and any kill rules that fired.

### 6.6 `plan <cascade.json>`

Plans a cheapest-first cascade over a ladder of models and prints each rung's cost, the expected, best, and worst case, and any rungs dropped for the budget.

### 6.7 Flags

| Flag | Meaning |
|---|---|
| `--per-request <usd>` | A per-request USD cap for `simulate` |
| `--per-task <usd>` | A per-task USD cap for `simulate` |
| `--per-day <usd>` | A per-day USD cap for `simulate` |
| `--help`, `-h` | Show help |
| `--version`, `-v` | Show the version |

### 6.8 Exit codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `2` | Usage error (unknown command, missing argument, malformed flag) |
| `10` | File not found |
| `20` | Invalid input (unreadable file, invalid JSON, an unknown model or malformed plan) |
| `30` | The budget ceiling tripped |

---

## 7. Runtime expectations

- Treasury is a library; it does not call out to any service at import time and makes no outbound network calls of its own. Prices are supplied data, never fetched.
- Every calculation is synchronous and deterministic for given inputs: pricing, forecasting, cache decisions, and cascade planning read no clock and draw no randomness. Where a time is needed (budget day boundaries, staleness), the caller supplies it through an injectable `Clock` or an explicit timestamp.
- The core is node-free; only `./node` touches `node:fs`, and only when you import it for disk.
- The budget is a hard ceiling checked before a spend, not an after-the-fact report; `authorize` never mutates and `record` commits.

---

## 8. Non-goals (in 1.0)

- **No network price sync.** The price table is static reference data, overridable via `withPrices` or a caller-supplied table; Treasury never fetches a price over the network.
- **No tokenizer.** Treasury prices the token counts the caller declares; counting tokens from text is out of scope.
- **No learned routing.** The cascade is a transparent cheapest-first plan weighted by caller-supplied accept probabilities; a learned router is not part of 1.0.
- **No dashboard.** Treasury is a library and a CLI, not a service or a UI; observability and reporting are the host's concern.

---

**Owner:** David C Cavalcante, davcavalcante@proton.me, Takk Innovate Studio, https://takk.ag
**Repository:** github.com/davccavalcante/treasury
