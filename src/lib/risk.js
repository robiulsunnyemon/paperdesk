export const POINT_VALUE = {
  ES: 50,
  NQ: 20,
  MES: 5,
  MNQ: 2,
  YM: 5,
  RTY: 50,
  CL: 1000,
  GC: 100,
  MGC: 10,
};

export const INSTRUMENTS = Object.keys(POINT_VALUE);

export const TICK = {
  ES: 0.25,
  MES: 0.25,
  NQ: 0.25,
  MNQ: 0.25,
  YM: 1,
  RTY: 0.1,
  CL: 0.01,
  GC: 0.1,
  MGC: 0.1,
};

function tickDecimals(tick) {
  const str = String(tick);
  const idx = str.indexOf(".");
  return idx === -1 ? 0 : str.length - idx - 1;
}

export const roundTick = (price, instrument) => {
  const num = Number(price);
  if (!Number.isFinite(num)) return 0;
  const tick = TICK[instrument] ?? 0.25;
  const decimals = tickDecimals(tick);
  return Number((Math.round(num / tick) * tick).toFixed(decimals));
};

export function sizeContracts({ equity, riskPercent, stopPoints, pointValue, maxContracts = 10 }) {
  const eq = Number(equity);
  const pct = Number(riskPercent);
  const stop = Number(stopPoints);
  const pv = Number(pointValue);
  if (!Number.isFinite(eq) || eq <= 0) return 0;
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  if (!Number.isFinite(stop) || stop <= 0) return 0;
  const riskDollars = (eq * pct) / 100;
  const riskPerContract = Math.max(stop * (Number.isFinite(pv) && pv > 0 ? pv : 1), 0.01);
  const raw = Math.floor(riskDollars / riskPerContract);
  const cap = Math.max(0, Math.floor(Number(maxContracts) || 0));
  return Math.max(0, Math.min(raw, cap));
}

export function calculatePnl({ side, entryPrice, exitPrice, qty, instrument }) {
  const entry = Number(entryPrice);
  const exit = Number(exitPrice);
  const count = Number(qty);
  if (!Number.isFinite(entry) || !Number.isFinite(exit) || !Number.isFinite(count) || count <= 0) return 0;
  const direction = side === "long" ? 1 : -1;
  const perPoint = POINT_VALUE[instrument] ?? 1;
  return Number(((exit - entry) * direction * count * perPoint).toFixed(2));
}

export function parseTimeMinutes(hhmm, fallback = 15 * 60 + 55) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallback;
  return hours * 60 + minutes;
}

export function etMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

export function todayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(date);
}

export function guardrails({ settings, tradesToday = 0, realizedToday = 0, now = new Date() }) {
  const reasons = [];
  const lossLimit = Math.max(0, Number(settings?.daily_loss_limit ?? 100));
  const maxTrades = Math.max(0, Math.floor(Number(settings?.max_trades_per_day ?? 4)));
  const flatten = String(settings?.flatten_at || "15:55");
  if (lossLimit > 0 && realizedToday <= -lossLimit) {
    reasons.push(`Daily loss limit reached (${realizedToday.toFixed(2)})`);
  }
  if (tradesToday >= maxTrades) {
    reasons.push(`Daily trade cap reached (${maxTrades})`);
  }
  const flattenMinutes = parseTimeMinutes(flatten);
  if (etMinutes(now) >= flattenMinutes) {
    reasons.push(`Past flatten time ${flatten} ET`);
  }
  return {
    blocked: reasons.length > 0,
    reasons,
    tradesLeft: Math.max(0, maxTrades - tradesToday),
    lossBudgetLeft: Math.max(0, lossLimit + Math.min(0, realizedToday)),
  };
}
