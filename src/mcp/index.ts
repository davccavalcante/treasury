/**
 * `@takk/treasury/mcp`: Treasury as a Model Context Protocol surface. Three
 * cost-policy tools, `treasury_forecast`, `treasury_budget`, and
 * `treasury_cache`, plus a readable `treasury://pricing` resource, exposed as
 * plain objects that register on any MCP server with no SDK dependency. Every
 * handler is deterministic and node-free.
 */

import { BudgetLedger, budgetFromUsd } from "../budget/budget.js";
import { forecast } from "../forecast/forecast.js";
import { toUsd, usd } from "../money.js";
import { evaluateCache } from "../prefixcache/prefixcache.js";
import { DEFAULT_PRICE_TABLE } from "../pricing/index.js";
import { asModelId, type ModelId, type ModelPrice } from "../types.js";

/** A minimal, SDK-free MCP tool descriptor. */
export interface McpTool<Input = unknown, Output = unknown> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  handler(input: Input): Output;
}

/** A minimal MCP resource descriptor. */
export interface McpResource<Output = unknown> {
  readonly uri: string;
  readonly name: string;
  readonly description: string;
  readonly mimeType: string;
  read(): Output;
}

interface ForecastToolInput {
  readonly steps: ReadonlyArray<{
    readonly model: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cachedInputTokens?: number;
    readonly cacheWriteTokens?: number;
    readonly label?: string;
  }>;
  readonly variance?: number;
}

interface BudgetToolInput {
  readonly estimateUsd: number;
  readonly perRequest?: number;
  readonly perTask?: number;
  readonly perDay?: number;
}

interface CacheToolInput {
  readonly model: string;
  readonly prefixTokens: number;
  readonly expectedReuses: number;
  readonly secondsSinceWrite?: number;
}

/** Build the forecast tool bound to a price table (default: the built-in one). */
export function createForecastTool(
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): McpTool<ForecastToolInput, Record<string, unknown>> {
  return {
    name: "treasury_forecast",
    description: "Forecast the USD cost of an arrangement of model calls before running it.",
    inputSchema: {
      type: "object",
      required: ["steps"],
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            required: ["model", "inputTokens", "outputTokens"],
            properties: {
              model: { type: "string" },
              inputTokens: { type: "number" },
              outputTokens: { type: "number" },
              cachedInputTokens: { type: "number" },
              cacheWriteTokens: { type: "number" },
              label: { type: "string" },
            },
          },
        },
        variance: { type: "number" },
      },
    },
    handler(input) {
      const result = forecast(
        {
          steps: input.steps.map((step) => ({
            model: asModelId(step.model),
            usage: {
              inputTokens: step.inputTokens,
              outputTokens: step.outputTokens,
              ...(step.cachedInputTokens !== undefined
                ? { cachedInputTokens: step.cachedInputTokens }
                : {}),
              ...(step.cacheWriteTokens !== undefined
                ? { cacheWriteTokens: step.cacheWriteTokens }
                : {}),
            },
            ...(step.label !== undefined ? { label: step.label } : {}),
          })),
        },
        { table, ...(input.variance !== undefined ? { variance: input.variance } : {}) },
      );
      return {
        totalUsd: toUsd(result.totalMicros),
        lowUsd: toUsd(result.lowMicros),
        highUsd: toUsd(result.highMicros),
        tokens: result.tokens,
      };
    },
  };
}

/** Build the stateless budget authorization tool. */
export function createBudgetTool(): McpTool<BudgetToolInput, Record<string, unknown>> {
  return {
    name: "treasury_budget",
    description: "Check whether a proposed USD spend fits per-request, per-task, and per-day caps.",
    inputSchema: {
      type: "object",
      required: ["estimateUsd"],
      properties: {
        estimateUsd: { type: "number" },
        perRequest: { type: "number" },
        perTask: { type: "number" },
        perDay: { type: "number" },
      },
    },
    handler(input) {
      const ledger = new BudgetLedger({
        limits: budgetFromUsd({
          ...(input.perRequest !== undefined ? { perRequest: input.perRequest } : {}),
          ...(input.perTask !== undefined ? { perTask: input.perTask } : {}),
          ...(input.perDay !== undefined ? { perDay: input.perDay } : {}),
        }),
      });
      const decision = ledger.authorize(usd(input.estimateUsd));
      return {
        allowed: decision.allowed,
        breachedScope: decision.breachedScope ?? null,
        remainingUsd: Number.isFinite(decision.remainingMicros)
          ? toUsd(decision.remainingMicros)
          : null,
      };
    },
  };
}

/** Build the prefix-cache decision tool bound to a price table. */
export function createCacheTool(
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): McpTool<CacheToolInput, Record<string, unknown>> {
  return {
    name: "treasury_cache",
    description: "Decide whether caching a prompt prefix is safe and profitable.",
    inputSchema: {
      type: "object",
      required: ["model", "prefixTokens", "expectedReuses"],
      properties: {
        model: { type: "string" },
        prefixTokens: { type: "number" },
        expectedReuses: { type: "number" },
        secondsSinceWrite: { type: "number" },
      },
    },
    handler(input) {
      const decision = evaluateCache(
        {
          model: asModelId(input.model),
          prefixTokens: input.prefixTokens,
          expectedReuses: input.expectedReuses,
          ...(input.secondsSinceWrite !== undefined
            ? { secondsSinceWrite: input.secondsSinceWrite }
            : {}),
        },
        table,
      );
      return {
        cacheable: decision.cacheable,
        killedBy: decision.killedBy,
        breakEvenReuses: decision.economics.breakEvenReuses,
        netSavingsUsd: toUsd(decision.economics.netSavingsMicros),
      };
    },
  };
}

/** Build the pricing resource that serves the active price table as JSON. */
export function createPricingResource(
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): McpResource<Record<string, unknown>> {
  return {
    uri: "treasury://pricing",
    name: "Treasury price table",
    description: "The active provider price profiles used for all cost estimates.",
    mimeType: "application/json",
    read() {
      return { models: [...table.values()] };
    },
  };
}

/** Build all Treasury MCP tools plus the pricing resource in one call. */
export function createTreasuryTools(
  table: ReadonlyMap<ModelId, ModelPrice> = DEFAULT_PRICE_TABLE,
): {
  tools: readonly McpTool[];
  resource: McpResource;
} {
  return {
    tools: [createForecastTool(table), createBudgetTool(), createCacheTool(table)],
    resource: createPricingResource(table),
  };
}
