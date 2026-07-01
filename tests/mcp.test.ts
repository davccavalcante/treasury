import { describe, expect, it } from "vitest";
import {
  createBudgetTool,
  createCacheTool,
  createForecastTool,
  createPricingResource,
  createTreasuryTools,
} from "../src/mcp/index.js";

describe("mcp", () => {
  it("bundles three tools and a pricing resource", () => {
    const { tools, resource } = createTreasuryTools();
    expect(tools.map((t) => t.name)).toEqual([
      "treasury_forecast",
      "treasury_budget",
      "treasury_cache",
    ]);
    expect(resource.uri).toBe("treasury://pricing");
  });

  it("forecast tool returns a USD total", () => {
    const tool = createForecastTool();
    const result = tool.handler({
      steps: [{ model: "gpt-5-mini", inputTokens: 1_000_000, outputTokens: 0 }],
    });
    expect(result.totalUsd).toBe(0.25);
  });

  it("budget tool allows and denies a spend", () => {
    const tool = createBudgetTool();
    expect(tool.handler({ estimateUsd: 0.05, perRequest: 0.1 }).allowed).toBe(true);
    const denied = tool.handler({ estimateUsd: 0.2, perRequest: 0.1 });
    expect(denied.allowed).toBe(false);
    expect(denied.breachedScope).toBe("request");
  });

  it("cache tool decides profitability", () => {
    const tool = createCacheTool();
    expect(
      tool.handler({ model: "claude-opus-4.8", prefixTokens: 8000, expectedReuses: 20 }).cacheable,
    ).toBe(true);
  });

  it("pricing resource serves the whole table", () => {
    const resource = createPricingResource();
    const read = resource.read() as { models: unknown[] };
    expect(read.models.length).toBe(16);
  });
});
