import {
  DEFAULT_WATCHED_LEVELS,
  KEY_LEVEL_META,
  atr,
  atrSeries,
  bollingerSeries,
  computeKeyLevels,
  computeOpeningRange,
  ema,
  rsiSeries,
  toEtParts,
  volumeMaSeries,
  vwapSeries,
} from "./indicators.js";
import { parseTimeMinutes } from "./risk.js";

export { atr, ema };

const YAHOO = {
  ES: "ES=F",
  NQ: "NQ=F",
  MES: "MES=F",
  MNQ: "MNQ=F",
  YM: "YM=F",
  RTY: "RTY=F",
  CL: "CL=F",
  GC: "GC=F",
  MGC: "MGC=F",
};

const BASES = { ES: 6850, MES: 6850, NQ: 24200, MNQ: 24200, YM: 47200, RTY: 2350, CL: 68.4, GC: 3980, MGC: 3980 };
const MAX_FEED_STALE_MS = 20 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

export const TIMEFRAMES = ["1m", "3m", "5m", "15m", "1h", "4h", "1d"];

const TF_CONFIG = {
  "1m": { interval: "1m", range: "5d", stepMs: 60_000, syntheticBars: 420 },
  "3m": { interval: "2m", range: "5d", stepMs: 180_000, aggregateFromMs: 120_000, syntheticBars: 360 },
  "5m": { interval: "5m", range: "5d", stepMs: 300_000, syntheticBars: 420 },
  "15m": { interval: "15m", range: "1mo", stepMs: 900_000, syntheticBars: 360 },
  "1h": { interval: "60m", range: "1mo", stepMs: 3_600_000, syntheticBars: 240 },
  "4h": { interval: "60m", range: "3mo", stepMs: 14_400_000, aggregateHours: 4, syntheticBars: 180 },
  "1d": { interval: "1d", range: "1y", stepMs: 86_400_000, syntheticBars: 250 },
};

export function defaultRangeForTimeframe(timeframe) {
  return (TF_CONFIG[timeframe] ?? TF_CONFIG["5m"]).range;
}

function syntheticSeries(root, timeframe = "5m", now = Date.now()) {
  const cfg = TF_CONFIG[timeframe] ?? TF_CONFIG["5m"];
  const stepMs = cfg.stepMs;
  const count = cfg.syntheticBars;

  let seed = 7;
  for (const ch of `${root}:${timeframe}`) seed = (seed * 31 + ch.charCodeAt(0)) % 100000;
  const base = BASES[root] ?? 5000;
  const out = [];
  let price = base;
  const alignedNow = Math.floor(now / stepMs) * stepMs;

  for (let i = count; i >= 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const r1 = seed / 2147483648;
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const r2 = seed / 2147483648;

    const open = price;
    const drift = Math.sin(i / 14) * base * 0.00055 + Math.cos(i / 43) * base * 0.00035;
    const noise = (r1 - 0.5) * base * 0.0014;
    const close = Number((open + drift + noise).toFixed(2));
    const wick = base * 0.0006 * (0.4 + r2);
    const high = Number((Math.max(open, close) + wick).toFixed(2));
    const low = Number((Math.min(open, close) - wick).toFixed(2));
    const t = alignedNow - i * stepMs;
    const parts = toEtParts(t);
    const sessionBoost = parts.session === "ny" ? 2.4 : parts.session === "london" ? 1.35 : 0.7;
    const volume = Math.max(10, Math.round((450 + r2 * 1800) * sessionBoost * (1 + Math.abs(close - open) / (base * 0.001))));

    out.push({ t, open, high, low, close, volume });
    price = close;
  }
  return out;
}

function aggregateCandles(candles, bucketMs) {
  if (!candles.length) return [];
  const buckets = new Map();
  for (const c of candles) {
    const bucket = Math.floor(c.t / bucketMs) * bucketMs;
    const cur = buckets.get(bucket);
    if (!cur) {
      buckets.set(bucket, { t: bucket, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
    } else {
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
      cur.volume += c.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.t - b.t);
}

const MASSIVE_MULT = {
  "1m": { multiplier: 1, timespan: "minute", daysBack: 3 },
  "3m": { multiplier: 3, timespan: "minute", daysBack: 5 },
  "5m": { multiplier: 5, timespan: "minute", daysBack: 5 },
  "15m": { multiplier: 15, timespan: "minute", daysBack: 25 },
  "1h": { multiplier: 1, timespan: "hour", daysBack: 30 },
  "4h": { multiplier: 4, timespan: "hour", daysBack: 60 },
  "1d": { multiplier: 1, timespan: "day", daysBack: 365 },
};

async function fetchMassiveCandles(root, tf, apiKey, now) {
  const cfg = MASSIVE_MULT[tf] ?? MASSIVE_MULT["5m"];
  const toDate = new Date(now).toISOString().slice(0, 10);
  const fromDate = new Date(now - cfg.daysBack * 86_400_000).toISOString().slice(0, 10);
  // Massive.com (formerly Polygon.io) futures/index aggregates endpoint
  const ticker = encodeURIComponent(`I:${root}`);
  const url = `https://api.massive.com/v2/aggs/ticker/${ticker}/range/${cfg.multiplier}/${cfg.timespan}/${fromDate}/${toDate}?adjusted=true&sort=asc&limit=5000`;
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Massive.com HTTP ${res.status}`);
  const json = await res.json();
  const rows = Array.isArray(json?.results) ? json.results : [];
  const candles = rows
    .filter((r) => typeof r?.c === "number" && Number.isFinite(r.c))
    .map((r) => ({
      t: Number(r.t),
      open: Number((r.o ?? r.c).toFixed(2)),
      high: Number((r.h ?? r.c).toFixed(2)),
      low: Number((r.l ?? r.c).toFixed(2)),
      close: Number(r.c.toFixed(2)),
      volume: Math.max(0, Math.round(Number(r.v) || 0)),
    }));
  if (candles.length < 30) throw new Error("Massive.com returned insufficient bars");
  return candles;
}

export async function loadCandles(root, { now = Date.now(), timeframe = "5m", range, provider = "default", apiKey = "" } = {}) {
  const tf = TIMEFRAMES.includes(timeframe) ? timeframe : "5m";
  const cfg = TF_CONFIG[tf];
  const yahooInterval = cfg.interval;
  const yahooRange = range || cfg.range;
  const symbol = YAHOO[root] || `${root}=F`;

  const staleThresholdMs =
    tf === "1d" ? 72 * 60 * 60 * 1000 : tf === "4h" ? 8 * 60 * 60 * 1000 : MAX_FEED_STALE_MS;

  // Optional low-latency connector: Massive.com (formerly Polygon.io)
  if (provider === "massive" && apiKey) {
    try {
      const candles = await fetchMassiveCandles(root, tf, apiKey, now);
      const lastCandleTime = candles[candles.length - 1].t;
      const stale = !lastCandleTime || now - lastCandleTime > staleThresholdMs;
      return { candles, timeframe: tf, source: "market feed", provider: "massive", lastCandleTime, stale, feedError: null };
    } catch {
      // Gracefully fall through to default feed if Massive.com ticker/plan rejects the request.
    }
  }

  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(
        yahooInterval,
      )}&range=${encodeURIComponent(yahooRange)}`,
      {
        headers: { "user-agent": "Mozilla/5.0 (compatible; PaperdeskLab/1.0)", accept: "application/json" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!res.ok) throw new Error(`quote feed HTTP ${res.status}`);
    const json = await res.json();
    const result = json?.chart?.result?.[0];
    const quote = result?.indicators?.quote?.[0];
    const closes = quote?.close ?? [];
    const volumes = quote?.volume ?? [];
    let candles = [];

    for (let i = 0; i < closes.length; i++) {
      const close = closes[i];
      if (typeof close !== "number" || !Number.isFinite(close)) continue;
      const open = typeof quote.open?.[i] === "number" && Number.isFinite(quote.open[i]) ? quote.open[i] : close;
      const high = typeof quote.high?.[i] === "number" && Number.isFinite(quote.high[i]) ? quote.high[i] : Math.max(open, close);
      const low = typeof quote.low?.[i] === "number" && Number.isFinite(quote.low[i]) ? quote.low[i] : Math.min(open, close);
      const volume = typeof volumes[i] === "number" && Number.isFinite(volumes[i]) ? Math.max(0, Math.round(volumes[i])) : 0;
      candles.push({
        t: (result.timestamp?.[i] ?? 0) * 1000,
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume,
      });
    }

    if (tf === "3m") candles = aggregateCandles(candles, 180_000);
    else if (tf === "4h") candles = aggregateCandles(candles, 14_400_000);

    if (candles.length < 30) throw new Error("not enough candles");
    const lastCandleTime = candles[candles.length - 1].t;
    const stale = !lastCandleTime || now - lastCandleTime > staleThresholdMs;
    return { candles, timeframe: tf, source: "market feed", lastCandleTime, stale, feedError: null };
  } catch (error) {
    const candles = syntheticSeries(root, tf, now);
    return {
      candles,
      timeframe: tf,
      source: "simulated feed",
      lastCandleTime: candles[candles.length - 1]?.t ?? null,
      stale: true,
      feedError: error?.message ?? "market feed unavailable",
    };
  }
}

export function isWithinSessionWindow(timestampMs, sessionStart, sessionEnd) {
  if (!sessionStart && !sessionEnd) return true;
  const parts = toEtParts(timestampMs);
  const mins = parts.minutes;
  const start = sessionStart ? parseTimeMinutes(sessionStart, 0) : 0;
  const end = sessionEnd ? parseTimeMinutes(sessionEnd, 24 * 60) : 24 * 60;
  if (start <= end) return mins >= start && mins <= end;
  // Overnight wrap window (e.g. 18:00 - 02:00)
  return mins >= start || mins <= end;
}

const LEVEL_LABEL = Object.fromEntries(KEY_LEVEL_META.map((m) => [m.key, m.label]));

/**
 * Legacy EMA-only evaluator (kept for backwards compatibility with existing callers & unit tests).
 */
export function evaluate({ candles, fastEma = 9, slowEma = 21, atrPeriod = 14, atrMultiplier = 1.5 }) {
  const minRequired = Math.max(2, Number(slowEma) || 21);
  if (!Array.isArray(candles) || candles.length < minRequired) {
    const last = Array.isArray(candles) && candles.length ? candles[candles.length - 1] : null;
    return {
      side: null,
      price: last?.close ?? 0,
      atr: 0,
      fast: 0,
      slow: 0,
      stopDistance: 0,
      candleTime: last?.t ?? null,
      reason: `Not enough candles (${candles?.length ?? 0} of ${minRequired} required).`,
    };
  }

  const closes = candles.map((c) => c.close);
  const fast = ema(closes, fastEma);
  const slow = ema(closes, slowEma);
  const i = closes.length - 1;
  const averageRange = atr(candles, atrPeriod);
  const crossedUp = fast[i - 1] <= slow[i - 1] && fast[i] > slow[i];
  const crossedDown = fast[i - 1] >= slow[i - 1] && fast[i] < slow[i];
  const side = crossedUp ? "long" : crossedDown ? "short" : null;
  const stopDistance = averageRange * Number(atrMultiplier || 1.5);
  const price = closes[i];
  const candleTime = candles[i]?.t ?? null;
  const reason = side
    ? `EMA ${fastEma} crossed ${side === "long" ? "above" : "below"} EMA ${slowEma} at ${price.toFixed(2)}; ${atrMultiplier}x ATR(${atrPeriod}) stop ${stopDistance.toFixed(2)} pts.`
    : `No cross — EMA ${fastEma} ${fast[i].toFixed(2)} vs EMA ${slowEma} ${slow[i].toFixed(2)}.`;
  return { side, price, atr: averageRange, fast: fast[i], slow: slow[i], stopDistance, candleTime, reason };
}

/**
 * Pre-computes causal indicator arrays once so backtests run in O(N) instead of recomputing per bar.
 */
export function precomputeIndicators(candles, strategy = {}) {
  const closes = candles.map((c) => c.close);
  const fastPeriod = Number(strategy.fast_ema) || 9;
  const slowPeriod = Number(strategy.slow_ema) || 21;
  const atrPeriod = Number(strategy.atr_period) || 14;
  return {
    closes,
    fast: ema(closes, fastPeriod),
    slow: ema(closes, slowPeriod),
    atrArr: atrSeries(candles, atrPeriod),
    vwap: vwapSeries(candles),
    rsi: rsiSeries(closes, 14),
    volMa: volumeMaSeries(candles, 20),
    bb: bollingerSeries(closes, 20, 2),
  };
}

/**
 * Unified causal multi-strategy evaluator at bar `index` (defaults to last bar).
 * Supports: "ema_cross", "session_key_level" (SpacemanBTC key levels), and "orb_breakout".
 */
export function evaluateStrategy({ candles, strategy = {}, index = null, precomputed = null, keyLevelsOverride = null }) {
  if (!Array.isArray(candles) || candles.length < 3) {
    const last = Array.isArray(candles) && candles.length ? candles[candles.length - 1] : null;
    return {
      side: null,
      price: last?.close ?? 0,
      atr: 0,
      stopDistance: 0,
      candleTime: last?.t ?? null,
      matchedLevel: null,
      reason: "Not enough candles to evaluate strategy.",
    };
  }

  const i = index == null ? candles.length - 1 : Math.min(candles.length - 1, Math.max(1, index));
  const type = strategy.strategy_type || "ema_cross";
  const fastPeriod = Number(strategy.fast_ema) || 9;
  const slowPeriod = Number(strategy.slow_ema) || 21;
  const atrPeriod = Number(strategy.atr_period) || 14;
  const atrMult = Number(strategy.atr_multiplier) || 1.5;

  const minBars = type === "ema_cross" ? Math.max(2, slowPeriod) : Math.max(15, atrPeriod);
  if (i + 1 < minBars) {
    return {
      side: null,
      price: candles[i].close,
      atr: 0,
      stopDistance: 0,
      candleTime: candles[i].t,
      matchedLevel: null,
      reason: `Warming up (${i + 1} of ${minBars} candles).`,
    };
  }

  const bar = candles[i];
  const prev = candles[i - 1];

  // Session trading window gate (e.g. 08:15 - 11:50 ET)
  if (!isWithinSessionWindow(bar.t, strategy.session_start, strategy.session_end)) {
    return {
      side: null,
      price: bar.close,
      atr: 0,
      stopDistance: 0,
      candleTime: bar.t,
      matchedLevel: null,
      reason: `Outside strategy window (${strategy.session_start || "00:00"}–${strategy.session_end || "23:59"} ET).`,
    };
  }

  const ind = precomputed ?? precomputeIndicators(candles.slice(0, i + 1), strategy);
  const averageRange = ind.atrArr[i] || 0;
  const stopDistance = Math.max(averageRange * atrMult, 0.25);

  let side = null;
  let reason = "";
  let matchedLevel = null;

  if (type === "ema_cross") {
    const crossedUp = ind.fast[i - 1] <= ind.slow[i - 1] && ind.fast[i] > ind.slow[i];
    const crossedDown = ind.fast[i - 1] >= ind.slow[i - 1] && ind.fast[i] < ind.slow[i];
    side = crossedUp ? "long" : crossedDown ? "short" : null;
    reason = side
      ? `EMA ${fastPeriod} crossed ${side === "long" ? "above" : "below"} EMA ${slowPeriod} at ${bar.close.toFixed(2)}; ${atrMult}x ATR(${atrPeriod}) stop ${stopDistance.toFixed(2)} pts.`
      : `No EMA cross (${ind.fast[i].toFixed(2)} vs ${ind.slow[i].toFixed(2)}).`;
  } else if (type === "session_key_level") {
    const levels = keyLevelsOverride ?? computeKeyLevels(candles, i - 1);
    const watched =
      Array.isArray(strategy.watched_levels) && strategy.watched_levels.length
        ? strategy.watched_levels
        : DEFAULT_WATCHED_LEVELS;
    const entryMode = strategy.entry_mode || "confirmed_reclaim";
    const tolerance = Math.max(averageRange * 0.25, 0.25);

    for (const key of watched) {
      const lvl = levels[key];
      if (typeof lvl !== "number" || !Number.isFinite(lvl)) continue;

      if (entryMode === "first_touch") {
        // First-touch rebound/rejection: price comes from above and touches support, or from below and touches resistance.
        const touchedSupport = prev.close > lvl && bar.low <= lvl + tolerance && bar.close >= lvl - tolerance * 0.5;
        const touchedResistance = prev.close < lvl && bar.high >= lvl - tolerance && bar.close <= lvl + tolerance * 0.5;
        if (touchedSupport) {
          side = "long";
          matchedLevel = { key, label: LEVEL_LABEL[key] ?? key, price: lvl };
          reason = `First-touch support at ${matchedLevel.label} (${lvl.toFixed(2)}); stop ${stopDistance.toFixed(2)} pts.`;
          break;
        }
        if (touchedResistance) {
          side = "short";
          matchedLevel = { key, label: LEVEL_LABEL[key] ?? key, price: lvl };
          reason = `First-touch resistance at ${matchedLevel.label} (${lvl.toFixed(2)}); stop ${stopDistance.toFixed(2)} pts.`;
          break;
        }
      } else {
        // Confirmed sweep & reclaim (or rejection): bar sweeps through level and closes back across it in trend direction.
        const sweptLong = bar.low <= lvl && bar.close > lvl && bar.close > bar.open;
        const sweptShort = bar.high >= lvl && bar.close < lvl && bar.close < bar.open;
        if (sweptLong) {
          side = "long";
          matchedLevel = { key, label: LEVEL_LABEL[key] ?? key, price: lvl };
          reason = `Confirmed sweep & reclaim of ${matchedLevel.label} (${lvl.toFixed(2)}) at ${bar.close.toFixed(2)}; stop ${stopDistance.toFixed(2)} pts.`;
          break;
        }
        if (sweptShort) {
          side = "short";
          matchedLevel = { key, label: LEVEL_LABEL[key] ?? key, price: lvl };
          reason = `Confirmed sweep & rejection of ${matchedLevel.label} (${lvl.toFixed(2)}) at ${bar.close.toFixed(2)}; stop ${stopDistance.toFixed(2)} pts.`;
          break;
        }
      }
    }

    if (!side) {
      reason = `No ${entryMode === "first_touch" ? "touch" : "confirmed reclaim"} across ${watched.length} watched key levels.`;
    }
  } else if (type === "orb_breakout") {
    const orb = computeOpeningRange(candles, i);
    if (!orb.ready) {
      reason = "Opening range (09:30–09:45 ET) not formed yet.";
    } else {
      const brokeUp = prev.close <= orb.high && bar.close > orb.high && bar.close > bar.open;
      const brokeDown = prev.close >= orb.low && bar.close < orb.low && bar.close < bar.open;
      if (brokeUp) {
        side = "long";
        matchedLevel = { key: "orb_high", label: "ORB High", price: orb.high };
        reason = `Bullish ORB breakout above ${orb.high.toFixed(2)} (mid ${orb.mid.toFixed(2)}); stop ${stopDistance.toFixed(2)} pts.`;
      } else if (brokeDown) {
        side = "short";
        matchedLevel = { key: "orb_low", label: "ORB Low", price: orb.low };
        reason = `Bearish ORB breakdown below ${orb.low.toFixed(2)} (mid ${orb.mid.toFixed(2)}); stop ${stopDistance.toFixed(2)} pts.`;
      } else {
        reason = `Inside or past ORB (${orb.low.toFixed(2)}–${orb.high.toFixed(2)}).`;
      }
    }
  }

  // Optional confirmation filters (VWAP, Volume Spike, RSI)
  if (side) {
    const blockedFilters = [];
    if (strategy.use_vwap_filter) {
      const vwapVal = ind.vwap[i];
      if (side === "long" && bar.close < vwapVal) blockedFilters.push(`price below VWAP (${vwapVal.toFixed(2)})`);
      if (side === "short" && bar.close > vwapVal) blockedFilters.push(`price above VWAP (${vwapVal.toFixed(2)})`);
    }
    if (strategy.use_volume_filter) {
      const vol = Number(bar.volume) || 0;
      const avgVol = ind.volMa[i] || 0;
      if (avgVol > 0 && vol < avgVol * 1.15) {
        blockedFilters.push(`volume ${vol} < 1.15x avg (${Math.round(avgVol)})`);
      }
    }
    if (strategy.use_rsi_filter) {
      const rsiVal = ind.rsi[i];
      if (side === "long" && rsiVal > 72) blockedFilters.push(`RSI overbought (${rsiVal.toFixed(1)})`);
      if (side === "short" && rsiVal < 28) blockedFilters.push(`RSI oversold (${rsiVal.toFixed(1)})`);
    }
    if (blockedFilters.length) {
      return {
        side: null,
        price: bar.close,
        atr: averageRange,
        stopDistance,
        candleTime: bar.t,
        matchedLevel,
        reason: `Filtered out (${side}): ${blockedFilters.join(" · ")}`,
      };
    }
  }

  return {
    side,
    price: bar.close,
    atr: averageRange,
    fast: ind.fast[i],
    slow: ind.slow[i],
    vwap: ind.vwap[i],
    rsi: ind.rsi[i],
    stopDistance,
    candleTime: bar.t,
    matchedLevel,
    reason,
  };
}

/**
 * Estimates pre-entry expected adverse excursion (drawdown range) in USD based on recent ATR & stop distance.
 */
export function estimateExpectedMae({ atrValue, stopDistance, pointValue, qty }) {
  const pv = Number(pointValue) || 1;
  const count = Math.max(1, Number(qty) || 1);
  const stopPts = Math.max(0, Number(stopDistance) || 0);
  const avgRange = Math.max(0, Number(atrValue) || 0);
  const expectedPts = Math.min(stopPts, Math.max(avgRange * 0.65, stopPts * 0.45));
  return Number((expectedPts * pv * count).toFixed(2));
}
