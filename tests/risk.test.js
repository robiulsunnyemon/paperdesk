import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculatePnl, etMinutes, guardrails, parseTimeMinutes, roundTick, sizeContracts } from "../src/lib/risk.js";

describe("risk calculations", () => {
  it("rounds prices cleanly to instrument tick size without floating-point drift", () => {
    assert.equal(roundTick(68.40000000000001, "CL"), 68.4);
    assert.equal(roundTick(68.406, "CL"), 68.41);
    assert.equal(roundTick(5432.13, "MES"), 5432.25);
    assert.equal(roundTick(5432.12, "ES"), 5432);
    assert.equal(roundTick(2350.14, "RTY"), 2350.1);
    assert.equal(roundTick(NaN, "MES"), 0);
  });

  it("sizes contracts within equity risk budget and maxContracts cap", () => {
    // Equity $2000, 1% risk = $20; MES $5/pt, 2pt stop = $10/contract -> 2 contracts
    assert.equal(
      sizeContracts({ equity: 2000, riskPercent: 1, stopPoints: 2, pointValue: 5, maxContracts: 5 }),
      2,
    );
    // Cap applies when formula exceeds maxContracts
    assert.equal(
      sizeContracts({ equity: 50000, riskPercent: 2, stopPoints: 1, pointValue: 5, maxContracts: 3 }),
      3,
    );
    // Rejects invalid / zero inputs safely
    assert.equal(sizeContracts({ equity: 0, riskPercent: 1, stopPoints: 2, pointValue: 5, maxContracts: 3 }), 0);
    assert.equal(sizeContracts({ equity: 2000, riskPercent: 1, stopPoints: 0, pointValue: 5, maxContracts: 3 }), 0);
  });

  it("computes realized P&L accurately for long and short futures trades", () => {
    assert.equal(calculatePnl({ side: "long", entryPrice: 5000, exitPrice: 5010, qty: 2, instrument: "MES" }), 100);
    assert.equal(calculatePnl({ side: "short", entryPrice: 5000, exitPrice: 4990, qty: 2, instrument: "MES" }), 100);
    assert.equal(calculatePnl({ side: "long", entryPrice: 5000, exitPrice: 4995, qty: 1, instrument: "ES" }), -250);
    assert.equal(calculatePnl({ side: "short", entryPrice: 68.5, exitPrice: 69.0, qty: 1, instrument: "CL" }), -500);
  });

  it("handles midnight Eastern Time correctly with h23 clock", () => {
    // 2026-07-01T04:05:00Z is 00:05 EDT (UTC-4)
    const midnightEdt = new Date("2026-07-01T04:05:00.000Z");
    assert.equal(etMinutes(midnightEdt), 5);
  });

  it("parses HH:MM flatten time and enforces daily guardrails", () => {
    assert.equal(parseTimeMinutes("15:55"), 955);
    assert.equal(parseTimeMinutes("invalid", 900), 900);

    // 2026-07-01T14:00:00Z = 10:00 EDT (before 15:55)
    const morning = new Date("2026-07-01T14:00:00.000Z");
    const openGate = guardrails({
      settings: { daily_loss_limit: 100, max_trades_per_day: 4, flatten_at: "15:55" },
      tradesToday: 1,
      realizedToday: -40,
      now: morning,
    });
    assert.equal(openGate.blocked, false);
    assert.equal(openGate.tradesLeft, 3);
    assert.equal(openGate.lossBudgetLeft, 60);

    // 2026-07-01T20:00:00Z = 16:00 EDT (after 15:55)
    const afternoon = new Date("2026-07-01T20:00:00.000Z");
    const blockedGate = guardrails({
      settings: { daily_loss_limit: 100, max_trades_per_day: 4, flatten_at: "15:55" },
      tradesToday: 4,
      realizedToday: -120,
      now: afternoon,
    });
    assert.equal(blockedGate.blocked, true);
    assert.equal(blockedGate.reasons.length, 3);
    assert.equal(blockedGate.tradesLeft, 0);
    assert.equal(blockedGate.lossBudgetLeft, 0);
  });
});
