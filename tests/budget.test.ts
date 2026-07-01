import { describe, expect, it, vi } from "vitest";
import { BudgetLedger, budgetFromUsd, dayKey } from "../src/budget/index.js";
import { usd } from "../src/money.js";

describe("budget", () => {
  it("builds micro-USD limits from dollars", () => {
    const limits = budgetFromUsd({ perRequest: 1, perDay: 10 });
    expect(limits.perRequestMicros).toBe(usd(1));
    expect(limits.perDayMicros).toBe(usd(10));
    expect(limits.perTaskMicros).toBeUndefined();
  });

  it("authorizes within a per-request cap and vetoes above it", () => {
    const ledger = new BudgetLedger({ limits: budgetFromUsd({ perRequest: 0.5 }) });
    expect(ledger.authorize(usd(0.4)).allowed).toBe(true);
    const denied = ledger.authorize(usd(0.6));
    expect(denied.allowed).toBe(false);
    expect(denied.breachedScope).toBe("request");
  });

  it("accumulates per-task spend and blocks the next call", () => {
    const ledger = new BudgetLedger({ limits: budgetFromUsd({ perTask: 1 }), clock: () => 0 });
    ledger.record(usd(0.7), { taskId: "t1" });
    expect(ledger.authorize(usd(0.2), { taskId: "t1" }).allowed).toBe(true);
    expect(ledger.authorize(usd(0.5), { taskId: "t1" }).allowed).toBe(false);
    // A different task has its own budget.
    expect(ledger.authorize(usd(0.9), { taskId: "t2" }).allowed).toBe(true);
  });

  it("fires a depletion event exactly once when a cap is crossed", () => {
    const onDepleted = vi.fn();
    const ledger = new BudgetLedger({
      limits: budgetFromUsd({ perDay: 1 }),
      clock: () => 0,
      onDepleted,
    });
    ledger.record(usd(0.6));
    expect(onDepleted).not.toHaveBeenCalled();
    ledger.record(usd(0.6));
    expect(onDepleted).toHaveBeenCalledTimes(1);
    ledger.record(usd(0.6));
    expect(onDepleted).toHaveBeenCalledTimes(1);
    const event = onDepleted.mock.calls[0]![0];
    expect(event.scope).toBe("day");
    expect(event.overageMicros).toBe(usd(0.2));
  });

  it("keeps per-day totals separate across UTC days", () => {
    const day1 = Date.UTC(2026, 6, 1, 12);
    const day2 = Date.UTC(2026, 6, 2, 12);
    const ledger = new BudgetLedger({ limits: budgetFromUsd({ perDay: 1 }) });
    ledger.record(usd(0.9), { now: day1 });
    expect(ledger.authorize(usd(0.5), { now: day1 }).allowed).toBe(false);
    expect(ledger.authorize(usd(0.9), { now: day2 }).allowed).toBe(true);
  });

  it("reports and resets spend", () => {
    const ledger = new BudgetLedger({ clock: () => 0 });
    ledger.record(usd(0.3), { taskId: "t1" });
    expect(ledger.spent({ taskId: "t1" }).taskMicros).toBe(usd(0.3));
    ledger.reset();
    expect(ledger.spent({ taskId: "t1" }).taskMicros).toBe(0);
  });

  it("treats an empty budget as unlimited", () => {
    const ledger = new BudgetLedger();
    expect(ledger.authorize(usd(1000)).allowed).toBe(true);
  });

  it("derives a UTC day key", () => {
    expect(dayKey(Date.UTC(2026, 6, 1, 23, 59))).toBe("2026-07-01");
  });
});
