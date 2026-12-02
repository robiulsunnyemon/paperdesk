import { toEtParts } from "./indicators.js";

function computeR(trade) {
  if (typeof trade.r_multiple === "number" && Number.isFinite(trade.r_multiple)) return trade.r_multiple;
  const entry = Number(trade.entry_price);
  const stop = Number(trade.stop_price);
  const exit = Number(trade.exit_price);
  const risk = Math.abs(entry - stop);
  if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(exit)) return null;
  const dir = trade.side === "long" ? 1 : -1;
  return Number((((exit - entry) * dir) / risk).toFixed(2));
}

function summarizeGroup(trades) {
  const count = trades.length;
  const wins = trades.filter((t) => (Number(t.pnl) || 0) > 0).length;
  const losses = count - wins;
  const netPnl = Number(trades.reduce((s, t) => s + (Number(t.pnl) || 0), 0).toFixed(2));
  const grossWin = trades.filter((t) => (Number(t.pnl) || 0) > 0).reduce((s, t) => s + Number(t.pnl), 0);
  const grossLoss = Math.abs(trades.filter((t) => (Number(t.pnl) || 0) < 0).reduce((s, t) => s + Number(t.pnl), 0));
  const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : 0;
  const winRate = count ? Number(((wins / count) * 100).toFixed(1)) : 0;
  const expectancy = count ? Number((netPnl / count).toFixed(2)) : 0;

  const maes = trades.map((t) => Number(t.mae_dollars)).filter((v) => Number.isFinite(v) && v >= 0);
  const avgMae = maes.length ? Number((maes.reduce((s, v) => s + v, 0) / maes.length).toFixed(2)) : 0;
  const worstMae = maes.length ? Number(Math.max(...maes).toFixed(2)) : 0;

  const rs = trades.map(computeR).filter((v) => v != null);
  const avgR = rs.length ? Number((rs.reduce((s, v) => s + v, 0) / rs.length).toFixed(2)) : 0;

  return { count, wins, losses, winRate, netPnl, profitFactor, expectancy, avgMae, worstMae, avgR };
}

const R_BUCKETS = [
  { key: "lt_m2", label: "< -2R", test: (r) => r < -2 },
  { key: "m2_m1", label: "-2R to -1R", test: (r) => r >= -2 && r < -1 },
  { key: "m1_0", label: "-1R to 0R", test: (r) => r >= -1 && r < 0 },
  { key: "p0_p1", label: "0R to +1R", test: (r) => r >= 0 && r < 1 },
  { key: "p1_p2", label: "+1R to +2R", test: (r) => r >= 1 && r < 2 },
  { key: "gt_p2", label: "> +2R", test: (r) => r >= 2 },
];

export function buildAnalytics(trades = []) {
  const closed = trades.filter((t) => t.status === "closed");
  const overall = summarizeGroup(closed);

  // 1. Strategy-by-Strategy breakdown
  const byStrategyMap = new Map();
  for (const t of closed) {
    const key = t.strategy_name || "Manual / Unassigned";
    const arr = byStrategyMap.get(key) ?? [];
    arr.push(t);
    byStrategyMap.set(key, arr);
  }
  const byStrategy = [...byStrategyMap.entries()]
    .map(([name, items]) => ({ name, ...summarizeGroup(items) }))
    .sort((a, b) => b.netPnl - a.netPnl);

  // 2. Instrument breakdown
  const byInstMap = new Map();
  for (const t of closed) {
    const key = t.instrument || "OTHER";
    const arr = byInstMap.get(key) ?? [];
    arr.push(t);
    byInstMap.set(key, arr);
  }
  const byInstrument = [...byInstMap.entries()]
    .map(([instrument, items]) => ({ instrument, ...summarizeGroup(items) }))
    .sort((a, b) => b.netPnl - a.netPnl);

  // 3. Time-of-Day Performance & Drawdown Heatmap (ET hours)
  const byHourMap = new Map();
  for (const t of closed) {
    const ts = t.opened_at ? Date.parse(t.opened_at) : t.closed_at ? Date.parse(t.closed_at) : NaN;
    if (!Number.isFinite(ts)) continue;
    const { hour } = toEtParts(ts);
    const arr = byHourMap.get(hour) ?? [];
    arr.push(t);
    byHourMap.set(hour, arr);
  }

  // Always include core trading hours 07:00 - 16:00 ET plus any overnight hours with trades
  const hours = new Set([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, ...byHourMap.keys()]);
  const timeOfDay = [...hours]
    .sort((a, b) => a - b)
    .map((hour) => {
      const items = byHourMap.get(hour) ?? [];
      return {
        hour,
        label: `${String(hour).padStart(2, "0")}:00 ET`,
        ...summarizeGroup(items),
      };
    });

  // 4. R-Multiple Distribution
  const rValues = closed.map(computeR).filter((v) => v != null);
  const rDistribution = R_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    count: rValues.filter(b.test).length,
    positive: b.key.startsWith("p") || b.key.startsWith("gt"),
  }));

  // 5. Execution Mode breakdown (paper_sim vs demo vs live)
  const byModeMap = new Map();
  for (const t of closed) {
    const mode = t.environment || "demo";
    const arr = byModeMap.get(mode) ?? [];
    arr.push(t);
    byModeMap.set(mode, arr);
  }
  const byMode = [...byModeMap.entries()].map(([mode, items]) => ({ mode, ...summarizeGroup(items) }));

  return {
    overall,
    byStrategy,
    byInstrument,
    timeOfDay,
    rDistribution,
    byMode,
  };
}
