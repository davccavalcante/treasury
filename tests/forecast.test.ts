import { describe, expect, it } from "vitest";
import { forecast } from "../src/forecast/index.js";
import { toUsd } from "../src/money.js";
import { asModelId } from "../src/types.js";

describe("forecast", () => {
  it("sums per-step cost and aggregates tokens", () => {
    const result = forecast({
      steps: [
        { model: asModelId("gpt-5-mini"), usage: { inputTokens: 1_000_000, outputTokens: 0 } },
        { model: asModelId("gpt-5-mini"), usage: { inputTokens: 0, outputTokens: 1_000_000 } },
      ],
    });
    expect(toUsd(result.totalMicros)).toBe(0.25 + 2);
    expect(result.tokens.total).toBe(2_000_000);
    expect(toUsd(result.perModel.get(asModelId("gpt-5-mini"))!)).toBe(2.25);
  });

  it("produces a symmetric confidence band from the variance", () => {
    const result = forecast(
      {
        steps: [
          { model: asModelId("gpt-5-mini"), usage: { inputTokens: 1_000_000, outputTokens: 0 } },
        ],
      },
      { variance: 0.2 },
    );
    expect(toUsd(result.lowMicros)).toBeCloseTo(0.25 * 0.8, 6);
    expect(toUsd(result.highMicros)).toBeCloseTo(0.25 * 1.2, 6);
  });

  it("clamps variance into [0,1]", () => {
    const result = forecast(
      {
        steps: [
          { model: asModelId("gpt-5-mini"), usage: { inputTokens: 1_000_000, outputTokens: 0 } },
        ],
      },
      { variance: 5 },
    );
    expect(result.lowMicros).toBe(0);
  });

  it("keeps step labels when provided", () => {
    const result = forecast({
      steps: [
        {
          model: asModelId("gpt-5-nano"),
          usage: { inputTokens: 10, outputTokens: 10 },
          label: "draft",
        },
      ],
    });
    expect(result.steps[0]?.label).toBe("draft");
  });

  it("forecasts an empty plan as zero", () => {
    const result = forecast({ steps: [] });
    expect(result.totalMicros).toBe(0);
    expect(result.tokens.total).toBe(0);
  });
});
