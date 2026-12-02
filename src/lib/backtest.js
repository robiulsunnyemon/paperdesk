import { toEtParts } from "./indicators.js";
import { evaluateStrategy, precomputeIndicators } from "./market.server.js";
import { POINT_VALUE, TICK, calculatePnl, parseTimeMinutes, roundTick, sizeContracts } from "./risk.js";

function updateRange(map, key, candle) {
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
 * Incrementally computes causal SpacemanBTC key levels for every bar i using strictly bars 0..i-1.
 * Avoids O(N^2) recomputation during backtests while preserving zero look-ahead.
 */
function buildCausalKeyLevelsByBar(candles) {
  const dayMap = new Map();
  const weekMap = new Map();
  const block4hMap = new Map();
  const sessionMap = new Map();
  const dayOrder = [];
  const weekOrder = [];
  const block4hOrder = [];
  const result = new Array(candles.length);

  const snapshot = (lastParts) => {
    if (!lastParts || !dayOrder.length) return {};
    const curDay = dayMap.get(dayOrder[dayOrder.length - 1]);
    const prevDay = dayOrder.length >= 2 ? dayMap.get(dayOrder[dayOrder.length - 2]) : null;
    const prevWeek = weekOrder.length >= 2 ? weekMap.get(weekOrder[weekOrder.length - 2]) : null;
    const cur4h = block4hMap.get(block4hOrder[block4hOrder.length - 1]);
    const prev4h = block4hOrder.length >= 2 ? block4hMap.get(block4hOrder[block4hOrder.length - 2]) : null;

    const latestSession = (name) => {
      const todayRec = sessionMap.get(`${lastParts.tradingDay}:${name}`);
      if (todayRec) return todayRec;
      for (let d = dayOrder.length - 2; d >= 0; d--) {
        const rec = sessionMap.get(`${dayOrder[d]}:${name}`);
        if (rec) return rec;
      }
      return null;
    };

    const asia = latestSession("asia");
    const london = latestSession("london");
    const ny = latestSession("ny");

    const levels = {};
    const put = (k, v) => {
      if (typeof v === "number" && Number.isFinite(v)) levels[k] = Number(v.toFixed(2));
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
  };

  let prevParts = null;
  for (let i = 0; i < candles.length; i++) {
    // Levels visible at bar i are strictly formed from bars 0..i-1.
    result[i] = snapshot(prevParts);

    const c = candles[i];
    const parts = toEtParts(c.t);
    if (!dayMap.has(parts.tradingDay)) dayOrder.push(parts.tradingDay);
    if (!weekMap.has(parts.weekKey)) weekOrder.push(parts.weekKey);
    if (!block4hMap.has(parts.block4h)) block4hOrder.push(parts.block4h);

    updateRange(dayMap, parts.tradingDay, c);
    updateRange(weekMap, parts.weekKey, c);
    updateRange(block4hMap, parts.block4h, c);
    if (parts.session === "asia" || parts.session === "london" || parts.session === "ny") {
      updateRange(sessionMap, `${parts.tradingDay}:${parts.session}`, c);
    }
    prevParts = parts;
  }

  return result;
}

/**
 * Deterministic, zero-look-ahead strategy backtester with MAE (Max Adverse Excursion),
 * MFE (Max Favorable Excursion), slippage/commission accounting, and intraday cutoff enforcement.
 */
export function runStrategyBacktest({
  candles,
  strategy,
  startingBalance = 500,
  dailyLossLimit = 0,
  maxTradesPerDay = 6,
  flattenAt = "15:55",
  commissionPerSide = 0.62,
  slippageTicks = 1,
  precomputed = null,
  causalLevels = null,
}) {
  const startEq = Math.max(1, Number(startingBalance) || 500);
  if (!Array.isArray(candles) || candles.length < 25) {
    return {
      summary: {
        trades: 0,
        wins: 0,
        losses: 0,
        winRate: 0,
        netPnl: 0,
        profitFactor: 0,
        expectancy: 0,
        maxDrawdownDollars: 0,
        maxDrawdownPct: 0,
        avgMaeDollars: 0,
        worstMaeDollars: 0,
        avgMfeDollars: 0,
        avgR: 0,
        startingBalance: startEq,
        finalEquity: startEq,
      },
      curve: [{ t: candles?.[0]?.t ?? Date.now(), equity: startEq, ddPct: 0 }],
      trades: [],
    };
  }

  const instrument = strategy?.instrument || "MES";
  const pv = POINT_VALUE[instrument] ?? 1;
  const tick = TICK[instrument] ?? 0.25;
  const slippagePts = tick * Math.max(0, Number(slippageTicks) || 0);
  const cutoffMin = parseTimeMinutes(flattenAt || "15:55");
  const rewardRatio = Number(strategy?.reward_ratio) || 2;
  const maxCap = Math.max(1, Math.floor(Number(strategy?.max_contracts) || 3));
  const fixedQty = Math.floor(Number(strategy?.fixed_contracts) || 0);
  const beR = Number(strategy?.breakeven_r) || 0;
  const allowOvernight = Boolean(strategy?.overnight_allowed);

  const ind = precomputed ?? precomputeIndicators(candles, strategy);
  const levelsByBar =
    causalLevels ?? (strategy?.strategy_type === "session_key_level" ? buildCausalKeyLevelsByBar(candles) : null);

  let equity = startEq;
  let peak = startEq;
  let maxDdDollars = 0;
  let maxDdPct = 0;
  let position = null;

  const dayTrades = new Map();
  const dayPnl = new Map();
  const trades = [];
  const curve = [{ t: candles[0].t, equity: startEq, ddPct: 0 }];

  const closePosition = (exitRawPrice, exitTime, exitReason, ambiguousCollision = false) => {
    const dir = position.side === "long" ? 1 : -1;
    // Slippage worsens exit price
    const exitPrice = roundTick(exitRawPrice - dir * slippagePts, instrument);
    const grossPnl = calculatePnl({
      side: position.side,
      entryPrice: position.entryPrice,
      exitPrice,
      qty: position.qty,
      instrument,
    });
    const fees = Number((commissionPerSide * 2 * position.qty).toFixed(2));
    const netPnl = Number((grossPnl - fees).toFixed(2));
    const riskPts = Math.abs(position.entryPrice - position.initialStop);
    const rMultiple = riskPts > 0 ? Number((((exitPrice - position.entryPrice) * dir) / riskPts).toFixed(2)) : 0;

    equity = Number((equity + netPnl).toFixed(2));
    if (equity > peak) peak = equity;
    const ddDollars = Math.max(0, peak - equity);
    const ddPct = peak > 0 ? (ddDollars / peak) * 100 : 0;
    if (ddDollars > maxDdDollars) maxDdDollars = ddDollars;
    if (ddPct > maxDdPct) maxDdPct = ddPct;

    const exitDay = toEtParts(exitTime).tradingDay;
    dayPnl.set(exitDay, (dayPnl.get(exitDay) ?? 0) + netPnl);

    trades.push({
      openedAt: new Date(position.openedAt).toISOString(),
      closedAt: new Date(exitTime).toISOString(),
      side: position.side,
      qty: position.qty,
      entryPrice: position.entryPrice,
      stopPrice: position.initialStop,
      targetPrice: position.targetPrice,
      exitPrice,
      pnl: netPnl,
      fees,
      rMultiple,
      maePoints: Number(position.maePoints.toFixed(2)),
      maeDollars: Number((position.maePoints * pv * position.qty).toFixed(2)),
      mfePoints: Number(position.mfePoints.toFixed(2)),
      mfeDollars: Number((position.mfePoints * pv * position.qty).toFixed(2)),
      reason: position.reason,
      exitReason,
      ambiguousCollision,
    });
    curve.push({ t: exitTime, equity, ddPct: Number(ddPct.toFixed(2)), pnl: netPnl });
    position = null;
  };

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];
    const parts = toEtParts(bar.t);

    // 1. Manage existing open position on bar i
    if (position) {
      const dir = position.side === "long" ? 1 : -1;
      const adverse = dir === 1 ? Math.max(0, position.entryPrice - bar.low) : Math.max(0, bar.high - position.entryPrice);
      const favorable = dir === 1 ? Math.max(0, bar.high - position.entryPrice) : Math.max(0, position.entryPrice - bar.low);
      if (adverse > position.maePoints) position.maePoints = adverse;
      if (favorable > position.mfePoints) position.mfePoints = favorable;

      const stopHit = dir === 1 ? bar.low <= position.stopPrice : bar.high >= position.stopPrice;
      const targetHit = dir === 1 ? bar.high >= position.targetPrice : bar.low <= position.targetPrice;

      if (stopHit && targetHit) {
        closePosition(position.stopPrice, bar.t, "Stop hit (same-bar collision conservative)", true);
      } else if (stopHit) {
        closePosition(
          position.stopPrice,
          bar.t,
          position.stopPrice === position.entryPrice ? "Breakeven stop" : "Stop loss",
        );
      } else if (targetHit) {
        closePosition(position.targetPrice, bar.t, "Profit target");
      } else if (!allowOvernight && parts.minutes >= cutoffMin) {
        closePosition(bar.close, bar.t, `Cutoff flatten (${flattenAt} ET)`);
      } else {
        // Optional breakeven / trailing stop update for NEXT bar (strictly causal)
        const riskPts = Math.abs(position.entryPrice - position.initialStop);
        if (beR > 0 && riskPts > 0 && favorable >= riskPts * beR) {
          if (dir === 1 && position.stopPrice < position.entryPrice) position.stopPrice = position.entryPrice;
          if (dir === -1 && position.stopPrice > position.entryPrice) position.stopPrice = position.entryPrice;
        }
        if (strategy?.trailing_stop && ind.atrArr[i] > 0) {
          const trailDist = ind.atrArr[i] * (Number(strategy.atr_multiplier) || 1.5);
          if (dir === 1) {
            const candidate = roundTick(bar.close - trailDist, instrument);
            if (candidate > position.stopPrice) position.stopPrice = candidate;
          } else {
            const candidate = roundTick(bar.close + trailDist, instrument);
            if (candidate < position.stopPrice) position.stopPrice = candidate;
          }
        }
      }
      continue;
    }

    // 2. Check daily guardrails before evaluating a new entry
    const countToday = dayTrades.get(parts.tradingDay) ?? 0;
    const realizedDay = dayPnl.get(parts.tradingDay) ?? 0;
    if (maxTradesPerDay > 0 && countToday >= maxTradesPerDay) continue;
    if (dailyLossLimit > 0 && realizedDay <= -dailyLossLimit) continue;
    if (!allowOvernight && parts.minutes >= cutoffMin) continue;

    const reading = evaluateStrategy({
      candles,
      strategy,
      index: i,
      precomputed: ind,
      keyLevelsOverride: levelsByBar ? levelsByBar[i] : null,
    });
    if (!reading.side) continue;

    const qty =
      fixedQty > 0
        ? Math.min(fixedQty, maxCap)
        : sizeContracts({
            equity: Math.max(equity, 1),
            riskPercent: strategy?.risk_percent ?? 1,
            stopPoints: reading.stopDistance,
            pointValue: pv,
            maxContracts: maxCap,
          });
    if (!qty) continue;

    const dir = reading.side === "long" ? 1 : -1;
    // Slippage worsens entry price
    const entryPrice = roundTick(reading.price + dir * slippagePts, instrument);
    const stopPrice = roundTick(entryPrice - dir * reading.stopDistance, instrument);
    const targetPrice = roundTick(entryPrice + dir * reading.stopDistance * rewardRatio, instrument);

    position = {
      side: reading.side,
      qty,
      entryPrice,
      stopPrice,
      initialStop: stopPrice,
      targetPrice,
      openedAt: bar.t,
      maePoints: 0,
      mfePoints: 0,
      reason: reading.reason,
    };
    dayTrades.set(parts.tradingDay, countToday + 1);
  }

  // Close any lingering open position at the final bar so stats are fully realized.
  if (position) {
    const last = candles[candles.length - 1];
    closePosition(last.close, last.t, "End of backtest window");
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const netPnl = Number((equity - startEq).toFixed(2));
  const winRate = trades.length ? Number(((wins.length / trades.length) * 100).toFixed(1)) : 0;
  const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : 0;
  const expectancy = trades.length ? Number((netPnl / trades.length).toFixed(2)) : 0;
  const avgMaeDollars = trades.length
    ? Number((trades.reduce((s, t) => s + t.maeDollars, 0) / trades.length).toFixed(2))
    : 0;
  const worstMaeDollars = trades.length ? Number(Math.max(...trades.map((t) => t.maeDollars)).toFixed(2)) : 0;
  const avgMfeDollars = trades.length
    ? Number((trades.reduce((s, t) => s + t.mfeDollars, 0) / trades.length).toFixed(2))
    : 0;
  const avgR = trades.length ? Number((trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length).toFixed(2)) : 0;

  return {
    summary: {
      trades: trades.length,
      wins: wins.length,
      losses: losses.length,
      winRate,
      netPnl,
      profitFactor,
      expectancy,
      maxDrawdownDollars: Number(maxDdDollars.toFixed(2)),
      maxDrawdownPct: Number(maxDdPct.toFixed(2)),
      avgMaeDollars,
      worstMaeDollars,
      avgMfeDollars,
      avgR,
      startingBalance: startEq,
      finalEquity: equity,
    },
    curve,
    trades,
  };
}

/**
 * Compares earlier vs later session windows, entry confirmation modes, and contract sizing
 * on the same historical candles so the user can see which timing minimizes drawdown (MAE).
 */
export function runTimingAndSizingComparison({ candles, strategy, startingBalance = 500, flattenAt = "15:55" }) {
  const precomputed = precomputeIndicators(candles, strategy);
  const causalLevels = strategy?.strategy_type === "session_key_level" ? buildCausalKeyLevelsByBar(candles) : null;

  const scenarios = [
    { key: "baseline", label: "Current settings", patch: {} },
    { key: "early_0800", label: "Early morning (08:00–11:50 ET)", patch: { session_start: "08:00", session_end: "11:50" } },
    { key: "client_0815", label: "Morning (08:15–11:50 ET)", patch: { session_start: "08:15", session_end: "11:50" } },
    { key: "open_0830", label: "Pre-open (08:30–11:50 ET)", patch: { session_start: "08:30", session_end: "11:50" } },
    { key: "rth_0930", label: "NY Cash Open (09:30–11:50 ET)", patch: { session_start: "09:30", session_end: "11:50" } },
    { key: "full_rth", label: "Full NY Session (09:30–15:30 ET)", patch: { session_start: "09:30", session_end: "15:30" } },
  ];

  if (strategy?.strategy_type === "session_key_level") {
    scenarios.push(
      { key: "mode_touch", label: "Entry: First Touch", patch: { entry_mode: "first_touch" } },
      { key: "mode_reclaim", label: "Entry: Confirmed Reclaim", patch: { entry_mode: "confirmed_reclaim" } },
    );
  }

  scenarios.push(
    { key: "size_1ct", label: "Fixed Size: 1 contract", patch: { fixed_contracts: 1 } },
    { key: "size_2ct", label: "Fixed Size: 2 contracts", patch: { fixed_contracts: Math.min(2, Number(strategy?.max_contracts) || 2) } },
  );

  return scenarios.map((sc) => {
    const res = runStrategyBacktest({
      candles,
      strategy: { ...strategy, ...sc.patch },
      startingBalance,
      flattenAt,
      precomputed,
      causalLevels,
    });
    return {
      key: sc.key,
      label: sc.label,
      ...res.summary,
    };
  });
}
