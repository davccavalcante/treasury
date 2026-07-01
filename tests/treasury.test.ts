import { describe, expect, it, vi } from "vitest";
import { toUsd } from "../src/money.js";
import { createTreasury } from "../src/treasury/index.js";
import { asModelId } from "../src/types.js";

const mini = asModelId("gpt-5-mini");

describe("treasury facade", () => {
  it("estimates and forecasts through the facade", () => {
    const treasury = createTreasury();
    expect(
      toUsd(treasury.estimate({ inputTokens: 1_000_000, outputTokens: 0 }, mini).totalMicros),
    ).toBe(0.25);
    const result = treasury.forecast({
      steps: [{ model: mini, usage: { inputTokens: 1_000_000, outputTokens: 0 } }],
    });
    expect(toUsd(result.totalMicros)).toBe(0.25);
  });

  it("simulates a plan against the budget without recording it", () => {
    const treasury = createTreasury({ budget: { perDay: 0.1 }, clock: () => 0 });
    const sim = treasury.simulate({
      steps: [{ model: mini, usage: { inputTokens: 1_000_000, outputTokens: 0 } }],
    });
    expect(sim.authorization.allowed).toBe(false);
    // Simulate does not spend.
    expect(treasury.report({ now: 0 }).dayMicros).toBe(0);
  });

  it("records actual spend and fires depletion", () => {
    const onDepleted = vi.fn();
    const treasury = createTreasury({ budget: { perDay: 0.2 }, clock: () => 0, onDepleted });
    treasury.record({ inputTokens: 1_000_000, outputTokens: 0 }, mini, { now: 0 }); // $0.25 > $0.20
    expect(onDepleted).toHaveBeenCalledTimes(1);
    expect(toUsd(treasury.report({ now: 0 }).dayMicros)).toBe(0.25);
  });

  it("exposes cache and cascade planning", () => {
    const treasury = createTreasury();
    expect(
      treasury.cache({
        model: asModelId("claude-opus-4.8"),
        prefixTokens: 8000,
        expectedReuses: 20,
      }).cacheable,
    ).toBe(true);
    const plan = treasury.plan({
      ladder: [
        { model: asModelId("gpt-5-nano"), usage: { inputTokens: 100, outputTokens: 100 } },
        { model: mini, usage: { inputTokens: 100, outputTokens: 100 } },
      ],
    });
    expect(plan.rungs[0]?.model).toBe(asModelId("gpt-5-nano"));
  });
});
