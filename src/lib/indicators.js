// Shared pure-JS technical indicators and SpacemanBTC-style Session Key Levels.
// Every series function is strictly causal (zero look-ahead): output[i] depends only on candles[0..i].

export const KEY_LEVEL_META = [
  { key: "daily_open", label: "Daily Open", group: "daily", color: "#2dd4bf", style: "solid" },
  { key: "prev_day_high", label: "Prev Day High", group: "daily", color: "#38bdf8", style: "solid" },
  { key: "prev_day_low", label: "Prev Day Low", group: "daily", color: "#38bdf8", style: "solid" },
  { key: "prev_week_high", label: "Prev Week High", group: "weekly", color: "#fde68a", style: "solid" },
  { key: "prev_week_low", label: "Prev Week Low", group: "weekly", color: "#fde68a", style: "solid" },
  { key: "four_h_open", label: "4H Open", group: "4h", color: "#f59e0b", style: "dashed" },
  { key: "prev_4h_high", label: "Prev 4H High", group: "4h", color: "#fb923c", style: "solid" },
  { key: "prev_4h_low", label: "Prev 4H Low", group: "4h", color: "#fb923c", style: "solid" },
  { key: "asia_open", label: "Asia Open", group: "asia", color: "#60a5fa", style: "dotted" },
  { key: "asia_high", label: "Asia High", group: "asia", color: "#3b82f6", style: "solid" },
  { key: "asia_low", label: "Asia Low", group: "asia", color: "#3b82f6", style: "solid" },
  { key: "london_open", label: "London Open", group: "london", color: "#818cf8", style: "dotted" },
  { key: "london_high", label: "London High", group: "london", color: "#6366f1", style: "solid" },
  { key: "london_low", label: "London Low", group: "london", color: "#6366f1", style: "solid" },
  { key: "ny_open", label: "New York Open", group: "ny", color: "#34d399", style: "dotted" },
  { key: "ny_high", label: "New York High", group: "ny", color: "#10b981", style: "solid" },
  { key: "ny_low", label: "New York Low", group: "ny", color: "#10b981", style: "solid" },
];

export const DEFAULT_WATCHED_LEVELS = [
  "daily_open",
  "prev_day_high",
  "prev_day_low",
  "prev_4h_high",
  "prev_4h_low",
  "asia_high",
  "asia_low",
  "london_high",
  "london_low",
  "ny_open",
];

const ET_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const WEEKDAY_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function toEtParts(timestampMs) {
  const date = new Date(timestampMs);
  const parts = ET_FORMATTER.formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const weekday = WEEKDAY_MAP[get("weekday")] ?? 0;
  const minutes = hour * 60 + minute;

  // Futures trading day rolls over at 18:00 ET (CME Globex convention).
  const utcMid = Date.UTC(year, month - 1, day);
  const shiftedMs = minutes >= 18 * 60 ? utcMid + 86_400_000 : utcMid;
  const td = new Date(shiftedMs);
  const tradingDay = `${td.getUTCFullYear()}-${String(td.getUTCMonth() + 1).padStart(2, "0")}-${String(
    td.getUTCDate(),
  ).padStart(2, "0")}`;

  // ISO-like Monday-anchored week key for the trading day.
  const tdDow = td.getUTCDay();
  const mondayOffset = (tdDow + 6) % 7;
  const monday = new Date(shiftedMs - mondayOffset * 86_400_000);
  const weekKey = `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(
    monday.getUTCDate(),
  ).padStart(2, "0")}`;

  // 4-hour block bucket in ET: 0, 4, 8, 12, 16, 20
  const block4h = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}:${Math.floor(hour / 4) * 4}`;

  // Session classification (New York time)
  // Asia: 18:00 - 02:59 ET | London: 03:00 - 08:29 ET | New York: 08:30 - 16:59 ET
  let session = "after_hours";
  if (minutes >= 18 * 60 || minutes < 3 * 60) session = "asia";
  else if (minutes >= 3 * 60 && minutes < 8 * 60 + 30) session = "london";
  else if (minutes >= 8 * 60 + 30 && minutes < 17 * 60) session = "ny";

  return { year, month, day, hour, minute, weekday, minutes, tradingDay, weekKey, block4h, session };
}

export function ema(values, period) {
  if (!Array.isArray(values) || !values.length) return [];
  const p = Math.max(1, Number(period) || 1);
  const k = 2 / (p + 1);
  const out = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[i] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function sma(values, period) {
  if (!Array.isArray(values) || !values.length) return [];
  const p = Math.max(1, Math.floor(Number(period) || 1));
  const out = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += Number(values[i]) || 0;
    if (i >= p) sum -= Number(values[i - p]) || 0;
    const denom = Math.min(i + 1, p);
    out.push(sum / denom);
  }
  return out;
}

export function atrSeries(candles, period = 14) {
  if (!Array.isArray(candles) || !candles.length) return [];
  const p = Math.max(1, Math.floor(Number(period) || 14));
  const tr = candles.map((c, i) => {
    if (i === 0) return Math.max(0, c.high - c.low);
    const prevClose = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
  return sma(tr, p);
}

export function atr(candles, period = 14) {
  const series = atrSeries(candles, period);
  return series.length ? series[series.length - 1] : 0;
}

export function vwapSeries(candles) {
  if (!Array.isArray(candles) || !candles.length) return [];
  const out = [];
  let currentDay = null;
  let cumPV = 0;
  let cumVol = 0;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const { tradingDay } = toEtParts(c.t);
    if (tradingDay !== currentDay) {
      currentDay = tradingDay;
      cumPV = 0;
      cumVol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Number(c.volume) > 0 ? Number(c.volume) : 1;
    cumPV += typical * vol;
    cumVol += vol;
    out.push(cumVol > 0 ? cumPV / cumVol : c.close);
  }
  return out;
}

export function rsiSeries(closes, period = 14) {
  if (!Array.isArray(closes) || !closes.length) return [];
  const p = Math.max(2, Math.floor(Number(period) || 14));
  const out = new Array(closes.length).fill(50);
  if (closes.length <= 1) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;

    if (i <= p) {
      avgGain += gain;
      avgLoss += loss;
      if (i === p) {
        avgGain /= p;
        avgLoss /= p;
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
      } else {
        const g = avgGain / i;
        const l = avgLoss / i;
        out[i] = l === 0 ? (g > 0 ? 100 : 50) : 100 - 100 / (1 + g / l);
      }
    } else {
      avgGain = (avgGain * (p - 1) + gain) / p;
      avgLoss = (avgLoss * (p - 1) + loss) / p;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }
  return out;
}

export function bollingerSeries(closes, period = 20, mult = 2) {
  if (!Array.isArray(closes) || !closes.length) return { upper: [], middle: [], lower: [] };
  const p = Math.max(2, Math.floor(Number(period) || 20));
  const m = Number(mult) || 2;
  const middle = sma(closes, p);
  const upper = [];
  const lower = [];

  for (let i = 0; i < closes.length; i++) {
    const start = Math.max(0, i - p + 1);
    const mean = middle[i];
    let variance = 0;
    const count = i - start + 1;
    for (let j = start; j <= i; j++) {
      const diff = closes[j] - mean;
      variance += diff * diff;
    }
    const sd = Math.sqrt(variance / count);
    upper.push(mean + sd * m);
    lower.push(mean - sd * m);
  }
  return { upper, middle, lower };
}

export function volumeMaSeries(candles, period = 20) {
  if (!Array.isArray(candles) || !candles.length) return [];
  return sma(
    candles.map((c) => Math.max(0, Number(c.volume) || 0)),
    period,
  );
}

function trackRange(map, key, candle) {
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { open: candle.open, high: candle.high, low: candle.low, close: candle.close });
  } else {
    if (candle.high > existing.high) existing.high = candle.high;
    if (candle.low < existing.low) existing.low = candle.low;
    existing.close = candle.close;
  }
}

/**
 * Computes SpacemanBTC-style Key Levels strictly from candles[0..endIndex] (zero look-ahead).
 * Returns an object mapping level keys to numeric prices (omitting unavailable levels).
 */
export function computeKeyLevels(candles, endIndex = null) {
  if (!Array.isArray(candles) || !candles.length) return {};
  const lastIdx = endIndex == null ? candles.length - 1 : Math.min(candles.length - 1, Math.max(0, endIndex));

  const dayMap = new Map();
  const weekMap = new Map();
  const block4hMap = new Map();
  const sessionMap = new Map();

  let lastParts = null;
  for (let i = 0; i <= lastIdx; i++) {
    const c = candles[i];
    const parts = toEtParts(c.t);
    lastParts = parts;

    trackRange(dayMap, parts.tradingDay, c);
    trackRange(weekMap, parts.weekKey, c);
    trackRange(block4hMap, parts.block4h, c);
    if (parts.session === "asia" || parts.session === "london" || parts.session === "ny") {
      trackRange(sessionMap, `${parts.tradingDay}:${parts.session}`, c);
    }
  }

  if (!lastParts) return {};

  const days = [...dayMap.keys()];
  const weeks = [...weekMap.keys()];
  const blocks4h = [...block4hMap.keys()];

  const curDay = dayMap.get(days[days.length - 1]);
  const prevDay = days.length >= 2 ? dayMap.get(days[days.length - 2]) : null;
  const prevWeek = weeks.length >= 2 ? weekMap.get(weeks[weeks.length - 2]) : null;
  const cur4h = block4hMap.get(blocks4h[blocks4h.length - 1]);
  const prev4h = blocks4h.length >= 2 ? block4hMap.get(blocks4h[blocks4h.length - 2]) : null;

  // Prefer current trading day's session; if not started yet, fall back to most recent completed session.
  const latestSession = (name) => {
    const todayRec = sessionMap.get(`${lastParts.tradingDay}:${name}`);
    if (todayRec) return todayRec;
    for (let i = days.length - 2; i >= 0; i--) {
      const rec = sessionMap.get(`${days[i]}:${name}`);
      if (rec) return rec;
    }
    return null;
  };

  const asia = latestSession("asia");
  const london = latestSession("london");
  const ny = latestSession("ny");

  const levels = {};
  const put = (key, value) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      levels[key] = Number(value.toFixed(2));
    }
  };

  put("daily_open", curDay?.open);
  put("prev_day_high", prevDay?.high);
  put("prev_day_low", prevDay?.low);
  put("prev_week_high", prevWeek?.high);
  put("prev_week_low", prevWeek?.low);
  put("four_h_open", cur4h?.open);
  put("prev_4h_high", prev4h?.high);
  put("prev_4h_low", prev4h?.low);
  put("asia_open", asia?.open);
  put("asia_high", asia?.high);
  put("asia_low", asia?.low);
  put("london_open", london?.open);
  put("london_high", london?.high);
  put("london_low", london?.low);
  put("ny_open", ny?.open);
  put("ny_high", ny?.high);
  put("ny_low", ny?.low);

  return levels;
}

/**
 * Computes the Opening Range (default 09:30 - 09:45 ET) for the trading day of candles[endIndex].
 * Strictly causal: only uses bars strictly before the endIndex bar if inside the OR window,
 * and returns ready: true only once the opening range window has completed.
 */
export function computeOpeningRange(candles, endIndex = null, { startMin = 9 * 60 + 30, endMin = 9 * 60 + 45 } = {}) {
  if (!Array.isArray(candles) || !candles.length) return { ready: false, high: null, low: null, mid: null };
  const lastIdx = endIndex == null ? candles.length - 1 : Math.min(candles.length - 1, Math.max(0, endIndex));
  const lastParts = toEtParts(candles[lastIdx].t);

  let high = -Infinity;
  let low = Infinity;
  let count = 0;

  for (let i = 0; i <= lastIdx; i++) {
    const c = candles[i];
    const parts = toEtParts(c.t);
    if (parts.tradingDay !== lastParts.tradingDay) continue;
    if (parts.minutes >= startMin && parts.minutes < endMin) {
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      count += 1;
    }
  }

  const ready = count > 0 && lastParts.minutes >= endMin;
  if (!ready || !Number.isFinite(high) || !Number.isFinite(low)) {
    return { ready: false, high: null, low: null, mid: null };
  }
  return {
    ready: true,
    high: Number(high.toFixed(2)),
    low: Number(low.toFixed(2)),
    mid: Number(((high + low) / 2).toFixed(2)),
  };
}
