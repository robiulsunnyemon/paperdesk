import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runStrategyBacktest, runTimingAndSizingComparison } from "../src/lib/backtest.js";
import { evaluateStrategy } from "../src/lib/market.server.js";

function etMs(iso) {
  return Date.parse(iso);
}

function makeIntradaySeries(count = 60, startIso = "2026-07-02T08:00:00-04:00", stepMs = 300_000) {
  const start = etMs(startIso);
  const out = [];
  let price = 20000;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 4) * 18;
    const open = price;
    const close = Number((20000 + wave + i * 0.5).toFixed(2));
    const high = Number((Math.max(open, close) + 8).toFixed(2));
    const low = Number((Math.min(open, close) - 8).toFixed(2));
    out.push({ t: start + i * stepMs, open, high, low, close, volume: 1000 + (i % 5) * 200 });
    price = close;
  }
  return out;
}

describe("multi-strategy evaluation and zero-look-ahead backtester", () => {
  it("detects confirmed key-level sweep & reclaim and enforces session window", () => {
    const candles = makeIntradaySeries(20, "2026-07-02T08:00:00-04:00");
    // Final bar sweeps below key level 20000 and closes bullishly back above it
    const lastIdx = candles.length - 1;
    candles[lastIdx] = {
      t: etMs("2026-07-02T09:35:00-04:00"),
      open: 19998,
      high: 20014,
      low: 19990,
      close: 20010,
      volume: 2500,
    };

    const strategy = {
      instrument: "MNQ",
      strategy_type: "session_key_level",
      entry_mode: "confirmed_reclaim",
      watched_levels: ["daily_open"],
      session_start: "08:15",
      session_end: "11:50",
      atr_period: 14,
      atr_multiplier: 1.5,
    };

    const reading = evaluateStrategy({
      candles,
      strategy,
      index: lastIdx,
      keyLevelsOverride: { daily_open: 20000 },
    });
    assert.equal(reading.side, "long");
    assert.equal(reading.matchedLevel?.key, "daily_open");

    // Outside session window -> must return no signal
    const outside = evaluateStrategy({
      candles,
      strategy: { ...strategy, session_start: "12:00", session_end: "14:00" },
      index: lastIdx,
      keyLevelsOverride: { daily_open: 20000 },
    });
    assert.equal(outside.side, null);
    assert.match(outside.reason, /Outside strategy window/);
  });

  it("tracks MAE/MFE, enforces max_contracts cap, and applies conservative stop/target collision", () => {
    const start = etMs("2026-07-02T08:00:00-04:00");
    const candles = [];
    // Clean monotonic downtrend from bar 0..24 so no early cross fires
    for (let i = 0; i < 25; i++) {
      const c = 20000 - i * 4;
      candles.push({ t: start + i * 300_000, open: c + 2, high: c + 5, low: c - 5, close: c, volume: 1000 });
    }
    // Sharp jump at bar 25 triggers bullish EMA 3/10 crossover
    candles.push({ t: start + 25 * 300_000, open: 19900, high: 20040, low: 19895, close: 20030, volume: 2500 });
    // Bar 26 spikes BOTH way below stop and way above target -> conservative collision must close at stop
    candles.push({ t: start + 26 * 300_000, open: 20030, high: 20600, low: 19200, close: 20100, volume: 3000 });
    for (let i = 27; i < 32; i++) {
      candles.push({ t: start + i * 300_000, open: 20100, high: 20105, low: 20095, close: 20100, volume: 1000 });
    }

    const strategy = {
      instrument: "MNQ",
      strategy_type: "ema_cross",
      fast_ema: 3,
      slow_ema: 10,
      atr_period: 5,
      atr_multiplier: 1.0,
      risk_percent: 2,
      reward_ratio: 2,
      fixed_contracts: 10, // exceeds max_contracts -> must be capped at 2
      max_contracts: 2,
      overnight_allowed: false,
    };

    const result = runStrategyBacktest({
      candles,
      strategy,
      startingBalance: 500,
      slippageTicks: 0,
      commissionPerSide: 0,
    });

    assert.ok(result.trades.length >= 1);
    const first = result.trades[0];
    assert.equal(first.qty, 2); // capped by max_contracts
    assert.equal(first.ambiguousCollision, true);
    assert.ok(first.maeDollars > 0);
    assert.ok(first.mfeDollars > 0);
    assert.ok(first.pnl < 0); // conservative collision fills stop first
  });

  it("produces entry-timing and sizing comparison scenarios", () => {
    const candles = makeIntradaySeries(60, "2026-07-02T08:00:00-04:00");
    const strategy = {
      instrument: "MNQ",
      strategy_type: "session_key_level",
      entry_mode: "confirmed_reclaim",
      watched_levels: ["daily_open", "asia_high", "london_high"],
      fast_ema: 9,
      slow_ema: 21,
      atr_period: 14,
      atr_multiplier: 1.5,
      risk_percent: 2,
      reward_ratio: 2,
      max_contracts: 2,
    };

    const comparison = runTimingAndSizingComparison({ candles, strategy, startingBalance: 500 });
    assert.ok(comparison.length >= 8);
    assert.ok(comparison.some((r) => r.key === "client_0815"));
    assert.ok(comparison.some((r) => r.key === "mode_touch"));
    assert.ok(comparison.some((r) => r.key === "size_1ct"));
  });
});
