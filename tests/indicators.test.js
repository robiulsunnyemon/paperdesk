import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bollingerSeries,
  computeKeyLevels,
  computeOpeningRange,
  rsiSeries,
  toEtParts,
  volumeMaSeries,
  vwapSeries,
} from "../src/lib/indicators.js";

function etMs(isoWithOffset) {
  return Date.parse(isoWithOffset);
}

describe("SpacemanBTC key levels and technical indicators", () => {
  it("computes Daily, Prev Day, 4H, Asia, London, and NY key levels without look-ahead", () => {
    const candles = [
      // Day 1 (2026-07-01 EDT = UTC-4)
      { t: etMs("2026-07-01T09:30:00-04:00"), open: 100, high: 112, low: 95, close: 108, volume: 1000 },
      { t: etMs("2026-07-01T14:00:00-04:00"), open: 108, high: 115, low: 102, close: 110, volume: 800 },
      // Day 2 Globex opens at 18:00 ET (Asia session)
      { t: etMs("2026-07-01T18:00:00-04:00"), open: 111, high: 118, low: 109, close: 116, volume: 500 },
      // Day 2 London session (03:00 - 08:29 ET)
      { t: etMs("2026-07-02T04:00:00-04:00"), open: 116, high: 122, low: 114, close: 120, volume: 900 },
      // Day 2 NY session (08:30+ ET)
      { t: etMs("2026-07-02T08:30:00-04:00"), open: 120, high: 125, low: 118, close: 123, volume: 1500 },
      // Future bar that must NOT affect index 4 levels
      { t: etMs("2026-07-02T10:00:00-04:00"), open: 123, high: 999, low: 1, close: 500, volume: 5000 },
    ];

    const levelsAt4 = computeKeyLevels(candles, 4);
    assert.equal(levelsAt4.prev_day_high, 115);
    assert.equal(levelsAt4.prev_day_low, 95);
    assert.equal(levelsAt4.daily_open, 111);
    assert.equal(levelsAt4.asia_high, 118);
    assert.equal(levelsAt4.asia_low, 109);
    assert.equal(levelsAt4.london_open, 116);
    assert.equal(levelsAt4.london_high, 122);
    assert.equal(levelsAt4.london_low, 114);
    assert.equal(levelsAt4.ny_open, 120);
    assert.equal(levelsAt4.ny_high, 125);
    assert.equal(levelsAt4.prev_4h_high, 122);
    assert.equal(levelsAt4.four_h_open, 120);

    // Mutate the future bar wildly and verify index 4 is completely unaffected (zero look-ahead)
    const mutated = candles.map((c, idx) => (idx === 5 ? { ...c, high: 12345, low: 0.1 } : c));
    assert.deepEqual(computeKeyLevels(mutated, 4), levelsAt4);
  });

  it("classifies CME Globex trading day rollover at 18:00 ET", () => {
    const beforeRoll = toEtParts(etMs("2026-07-01T17:55:00-04:00"));
    const afterRoll = toEtParts(etMs("2026-07-01T18:00:00-04:00"));
    assert.equal(beforeRoll.tradingDay, "2026-07-01");
    assert.equal(afterRoll.tradingDay, "2026-07-02");
    assert.equal(afterRoll.session, "asia");
  });

  it("computes causal VWAP, RSI, Bollinger Bands, Volume MA, and Opening Range", () => {
    const candles = [
      { t: etMs("2026-07-02T09:30:00-04:00"), open: 100, high: 104, low: 98, close: 102, volume: 100 },
      { t: etMs("2026-07-02T09:35:00-04:00"), open: 102, high: 106, low: 100, close: 105, volume: 200 },
      { t: etMs("2026-07-02T09:40:00-04:00"), open: 105, high: 108, low: 103, close: 107, volume: 300 },
      { t: etMs("2026-07-02T09:45:00-04:00"), open: 107, high: 112, low: 106, close: 111, volume: 400 },
    ];

    const vwap = vwapSeries(candles);
    assert.equal(vwap.length, 4);
    assert.ok(vwap[3] > 102 && vwap[3] < 110);

    const rsi = rsiSeries(candles.map((c) => c.close), 3);
    assert.equal(rsi.length, 4);
    assert.ok(rsi[3] > 80); // monotonic uptrend

    const bb = bollingerSeries(candles.map((c) => c.close), 3, 2);
    assert.ok(bb.upper[3] > bb.middle[3] && bb.middle[3] > bb.lower[3]);

    const volMa = volumeMaSeries(candles, 2);
    assert.equal(volMa[3], 350);

    // Opening range (09:30-09:45 ET) is not ready at 09:40, ready at 09:45
    assert.equal(computeOpeningRange(candles, 2).ready, false);
    const orb = computeOpeningRange(candles, 3);
    assert.equal(orb.ready, true);
    assert.equal(orb.high, 108);
    assert.equal(orb.low, 98);
    assert.equal(orb.mid, 103);
  });
});
