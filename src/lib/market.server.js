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

function syntheticSeries(root) {
  let seed = 7;
  for (const ch of String(root)) seed = (seed * 31 + ch.charCodeAt(0)) % 100000;
  const base = BASES[root] ?? 5000;
  const now = Date.now();
  const out = [];
  let price = base;
  for (let i = 90; i >= 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const r = seed / 2147483648;
    price = price + Math.sin(i / 11) * base * 0.00035 + (r - 0.5) * base * 0.0011;
    const spread = base * 0.0007 * (0.6 + r);
    out.push({ t: now - i * 300000, open: price, high: price + spread, low: price - spread, close: price });
  }
  return out;
}

export async function loadCandles(root, { now = Date.now() } = {}) {
  const symbol = YAHOO[root] || `${root}=F`;
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=1d`,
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
    const candles = [];
    for (let i = 0; i < closes.length; i++) {
      const close = closes[i];
      if (typeof close !== "number" || !Number.isFinite(close)) continue;
      candles.push({
        t: (result.timestamp?.[i] ?? 0) * 1000,
        open: typeof quote.open?.[i] === "number" ? quote.open[i] : close,
        high: typeof quote.high?.[i] === "number" ? quote.high[i] : close,
        low: typeof quote.low?.[i] === "number" ? quote.low[i] : close,
        close,
      });
    }
    if (candles.length < 30) throw new Error("not enough candles");
    const lastCandleTime = candles[candles.length - 1].t;
    const stale = !lastCandleTime || now - lastCandleTime > MAX_FEED_STALE_MS;
    return { candles, source: "market feed", lastCandleTime, stale, feedError: null };
  } catch (error) {
    const candles = syntheticSeries(root);
    return {
      candles,
      source: "simulated feed",
      lastCandleTime: candles[candles.length - 1]?.t ?? null,
      stale: true,
      feedError: error?.message ?? "market feed unavailable",
    };
  }
}

export function ema(values, period) {
  if (!Array.isArray(values) || !values.length) return [];
  const p = Math.max(1, Number(period) || 1);
  const k = 2 / (p + 1);
  const out = [];
  let prev = values[0] ?? 0;
  values.forEach((value, i) => {
    prev = i === 0 ? value : value * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

export function atr(candles, period = 14) {
  if (!Array.isArray(candles) || !candles.length) return 0;
  const ranges = candles.map((c, i) => {
    if (i === 0) return Math.max(0, c.high - c.low);
    const prevClose = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
  const slice = ranges.slice(-Math.max(1, Number(period) || 14));
  return slice.reduce((sum, value) => sum + value, 0) / Math.max(slice.length, 1);
}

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
