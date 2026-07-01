import { describe, expect, it } from "vitest";
import { planCascade } from "../src/cascade/index.js";
import { usd } from "../src/money.js";
import { asModelId } from "../src/types.js";

const usage = { inputTokens: 2000, outputTokens: 500 } as const;

describe("cascade", () => {
  it("orders the ladder cheapest first", () => {
    const plan = planCascade({
      ladder: [
        { model: asModelId("claude-opus-4.8"), usage },
        { model: asModelId("gpt-5-nano"), usage },
        { model: asModelId("gpt-5-mini"), usage },
      ],
    });
    expect(plan.rungs.map((r) => r.model)).toEqual(["gpt-5-nano", "gpt-5-mini", "claude-opus-4.8"]);
  });

  it("keeps expected cost between best and worst case", () => {
    const plan = planCascade({
      ladder: [
        { model: asModelId("gpt-5-nano"), usage },
        { model: asModelId("claude-opus-4.8"), usage },
      ],
      acceptRate: 0.5,
    });
    expect(plan.expectedMicros).toBeGreaterThanOrEqual(plan.bestCaseMicros);
    expect(plan.expectedMicros).toBeLessThanOrEqual(plan.worstCaseMicros);
  });

  it("weights the expected cost by per-rung accept probability", () => {
    // With a 100% accept on rung 0, the cascade never escalates: expected == best.
    const plan = planCascade({
      ladder: [
        { model: asModelId("gpt-5-nano"), usage, acceptProbability: 1 },
        { model: asModelId("claude-opus-4.8"), usage },
      ],
    });
    expect(plan.expectedMicros).toBe(plan.bestCaseMicros);
    expect(plan.rungs[1]?.reachProbability).toBe(0);
  });

  it("drops rungs that a budget cannot cover", () => {
    const plan = planCascade({
      ladder: [
        { model: asModelId("gpt-5-nano"), usage },
        { model: asModelId("claude-opus-4.8"), usage },
      ],
      budgetMicros: usd(0.001),
    });
    expect(plan.droppedModels).toContain(asModelId("claude-opus-4.8"));
    expect(plan.withinBudget).toBe(false);
  });

  it("throws on an empty ladder", () => {
    expect(() => planCascade({ ladder: [] })).toThrow(/at least one rung/);
  });
});
