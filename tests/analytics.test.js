import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAnalytics } from "../src/lib/analytics.js";

describe("trade analytics aggregations", () => {
  it("computes strategy, instrument, time-of-day MAE heatmap, and R-multiple distribution", () => {
    const trades = [
      {
        status: "closed",
        environment: "paper_sim",
        instrument: "MNQ",
        strategy_name: "NQ Key Level",
        side: "long",
        entry_price: 20000,
        stop_price: 19980,
        exit_price: 20050,
        pnl: 200,
        mae_dollars: 40,
        r_multiple: 2.5,
        opened_at: "2026-07-02T08:15:00-04:00",
        closed_at: "2026-07-02T11:50:00-04:00",
      },
      {
        status: "closed",
        environment: "paper_sim",
        instrument: "MNQ",
        strategy_name: "NQ Key Level",
        side: "short",
        entry_price: 20100,
        stop_price: 20120,
        exit_price: 20120,
        pnl: -80,
        mae_dollars: 85,
        r_multiple: -1.0,
        opened_at: "2026-07-02T10:20:00-04:00",
        closed_at: "2026-07-02T10:45:00-04:00",
      },
      {
        status: "closed",
        environment: "demo",
        instrument: "MES",
        strategy_name: "ORB Breakout",
        side: "long",
        entry_price: 6000,
        stop_price: 5990,
        exit_price: 6015,
        pnl: 75,
        mae_dollars: 25,
        r_multiple: 1.5,
        opened_at: "2026-07-02T09:50:00-04:00",
        closed_at: "2026-07-02T10:30:00-04:00",
      },
      {
        // Open trade must be excluded from realized closed analytics
        status: "open",
        environment: "paper_sim",
        instrument: "GC",
        strategy_name: "Gold Swing",
        side: "long",
        pnl: 999,
      },
    ];

    const out = buildAnalytics(trades);
    assert.equal(out.overall.count, 3);
    assert.equal(out.overall.wins, 2);
    assert.equal(out.overall.netPnl, 195);
    assert.equal(out.overall.worstMae, 85);

    assert.equal(out.byStrategy.length, 2);
    assert.equal(out.byStrategy[0].name, "NQ Key Level");
    assert.equal(out.byStrategy[0].netPnl, 120);

    assert.equal(out.byInstrument.length, 2);
    assert.equal(out.byInstrument[0].instrument, "MNQ");

    const hour8 = out.timeOfDay.find((h) => h.hour === 8);
    assert.equal(hour8?.count, 1);
    assert.equal(hour8?.netPnl, 200);
    assert.equal(hour8?.avgMae, 40);

    const gt2r = out.rDistribution.find((b) => b.key === "gt_p2");
    assert.equal(gt2r?.count, 1);
    const neg1 = out.rDistribution.find((b) => b.key === "m1_0");
    assert.equal(neg1?.count, 1);
  });
});
