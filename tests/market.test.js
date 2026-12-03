import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TIMEFRAMES, atr, defaultRangeForTimeframe, ema, evaluate } from "../src/lib/market.server.js";

function makeCandles(closes, spread = 2, startTime = 1_700_000_000_000) {
  return closes.map((close, idx) => ({
    t: startTime + idx * 300_000,
    open: close,
    high: close + spread,
    low: close - spread,
    close,
  }));
}

describe("market signal evaluation", () => {
  it("computes EMA and ATR reliably", () => {
    const out = ema([10, 10, 10, 10], 3);
    assert.deepEqual(out, [10, 10, 10, 10]);

    const candles = makeCandles([100, 100, 100, 100], 2.5);
    assert.equal(atr(candles, 3), 5);
  });

  it("detects bullish EMA crossover and returns candleTime", () => {
    // 25 flat/falling candles followed by sharp jump on final candle
    const closes = [
      110, 109, 108, 107, 106, 105, 104, 103, 102, 101,
      100, 99, 98, 97, 96, 95, 94, 93, 92, 91,
      90, 89, 88, 87, 130,
    ];
    const candles = makeCandles(closes, 1);
    const reading = evaluate({ candles, fastEma: 3, slowEma: 10, atrPeriod: 5, atrMultiplier: 1.5 });
    assert.equal(reading.side, "long");
    assert.equal(reading.price, 130);
    assert.equal(reading.candleTime, candles[candles.length - 1].t);
    assert.ok(reading.stopDistance > 0);
  });

  it("detects bearish EMA crossover", () => {
    const closes = [
      90, 91, 92, 93, 94, 95, 96, 97, 98, 99,
      100, 101, 102, 103, 104, 105, 106, 107, 108, 109,
      110, 111, 112, 113, 70,
    ];
    const candles = makeCandles(closes, 1);
    const reading = evaluate({ candles, fastEma: 3, slowEma: 10, atrPeriod: 5, atrMultiplier: 1.5 });
    assert.equal(reading.side, "short");
  });

  it("returns no signal safely when candle history is insufficient", () => {
    const candles = makeCandles([100, 101, 102], 1);
    const reading = evaluate({ candles, fastEma: 9, slowEma: 21 });
    assert.equal(reading.side, null);
    assert.match(reading.reason, /Not enough candles/);
  });

  it("supports 1m and 1d (daily) timeframes with appropriate history ranges", () => {
    assert.ok(TIMEFRAMES.includes("1m"));
    assert.ok(TIMEFRAMES.includes("1d"));
    assert.equal(defaultRangeForTimeframe("1m"), "5d");
    assert.equal(defaultRangeForTimeframe("1d"), "1y");
  });
});
