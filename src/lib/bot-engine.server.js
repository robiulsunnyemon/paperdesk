import { sendTradeAlert } from "@/lib/alerts.server";
import { decryptSettingsCredentials, getProviderSecret } from "@/lib/crypto.server";
import { atrSeries } from "@/lib/indicators";
import { estimateExpectedMae, evaluateStrategy, loadCandles } from "@/lib/market.server";
import { POINT_VALUE, calculatePnl, etMinutes, guardrails, parseTimeMinutes, roundTick, sizeContracts, todayKey } from "@/lib/risk";
import {
  authenticate,
  cancelOrder,
  cashSnapshot,
  contractItem,
  findExitFill,
  findFillForOrder,
  liquidatePosition,
  listAccounts,
  listFills,
  listOrders,
  listPositions,
  missingCredentials,
  placeBracketOrder,
  resolveContract,
} from "@/lib/tradovate.server";

export const ACCOUNT_DEFAULTS = {
  environment: "paper_sim",
  starting_balance: 2000,
  paper_balance: 500,
  daily_loss_limit: 100,
  max_trades_per_day: 4,
  flatten_at: "15:55",
  auto_flatten_at_cutoff: false,
  bot_status: "stopped",
  auto_execute: false,
  alert_channel: "none",
  alert_webhook_url: "",
  market_data_provider: "default",
};

// In-memory per-account execution lock prevents overlapping cycles in the same worker isolate.
const activeCycles = new Set();

export async function loadSettings(base44) {
  const rows = await base44.entities.LabAccount.list();
  if (rows.length) return rows[0];
  return base44.entities.LabAccount.create(ACCOUNT_DEFAULTS);
}

export function effectiveStartingBalance(settings) {
  if (settings?.environment === "paper_sim") {
    const paper = Number(settings?.paper_balance);
    if (Number.isFinite(paper) && paper > 0) return paper;
  }
  return Number(settings?.starting_balance) || 2000;
}

export async function fetchBrokerSnapshot(rawSettings) {
  const settings = await decryptSettingsCredentials(rawSettings);
  const env = settings.environment === "live" ? "live" : "demo";
  const token = await authenticate(env, settings);
  const accounts = await listAccounts(env, token);
  const accountId = settings.account_id || accounts[0]?.id || null;
  const matchedAccount = accounts.find((a) => String(a.id) === String(accountId)) ?? accounts[0] ?? null;
  const accountName = matchedAccount?.name ?? settings.account_name ?? null;

  const raw = await listPositions(env, token);
  const open = raw.filter((p) => (p.netPos ?? 0) !== 0 && (!accountId || String(p.accountId) === String(accountId)));
  const positions = [];
  for (const position of open.slice(0, 12)) {
    const contract = await contractItem(env, token, position.contractId).catch(() => null);
    positions.push({
      contractId: position.contractId,
      accountId: position.accountId,
      name: contract?.name ?? String(position.contractId),
      netPos: position.netPos,
      netPrice: position.netPrice,
    });
  }

  let balance = null;
  if (accountId) {
    const snap = await cashSnapshot(env, token, accountId).catch(() => null);
    balance = snap?.totalCashValue ?? snap?.totalCash ?? null;
  }

  return { env, token, accountId, accountName, accounts, positions, balance };
}

export function summarizeTrades(trades, settings) {
  const today = todayKey(new Date());
  const closedToday = trades.filter(
    (t) => t.status === "closed" && t.closed_at && todayKey(new Date(t.closed_at)) === today,
  );
  const realizedToday = closedToday.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
  const tradesToday = trades.filter((t) => t.opened_at && todayKey(new Date(t.opened_at)) === today).length;
  const closed = trades.filter((t) => t.status === "closed");
  const wins = closed.filter((t) => (Number(t.pnl) || 0) > 0).length;
  const grossWin = closed.filter((t) => (Number(t.pnl) || 0) > 0).reduce((s, t) => s + Number(t.pnl), 0);
  const grossLoss = Math.abs(closed.filter((t) => (Number(t.pnl) || 0) < 0).reduce((s, t) => s + Number(t.pnl), 0));
  const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : 0;

  const openTrades = trades.filter((t) => t.status === "open");
  const openRisk = openTrades.reduce((sum, t) => {
    const perPoint = POINT_VALUE[t.instrument] ?? 1;
    return sum + Math.abs((Number(t.entry_price) || 0) - (Number(t.stop_price) || 0)) * (Number(t.qty) || 0) * perPoint;
  }, 0);

  const maeValues = closed.map((t) => Number(t.mae_dollars)).filter((v) => Number.isFinite(v) && v >= 0);
  const avgMaeDollars = maeValues.length ? Number((maeValues.reduce((s, v) => s + v, 0) / maeValues.length).toFixed(2)) : 0;
  const worstMaeDollars = maeValues.length ? Number(Math.max(...maeValues).toFixed(2)) : 0;

  const start = effectiveStartingBalance(settings);
  const ordered = [...closed].sort((a, b) => new Date(a.closed_at) - new Date(b.closed_at));
  let running = start;
  let peak = start;
  let maxDrawdownDollars = 0;
  let maxDrawdownPct = 0;

  const curve = [{ t: "start", equity: start, ddPct: 0, tradeCount: 0 }];
  ordered.forEach((trade, idx) => {
    running += Number(trade.pnl) || 0;
    if (running > peak) peak = running;
    const ddDollars = Math.max(0, peak - running);
    const ddPct = peak > 0 ? (ddDollars / peak) * 100 : 0;
    if (ddDollars > maxDrawdownDollars) maxDrawdownDollars = ddDollars;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    curve.push({
      t: trade.closed_at,
      equity: Number(running.toFixed(2)),
      ddPct: Number(ddPct.toFixed(2)),
      pnl: Number(trade.pnl) || 0,
      instrument: trade.instrument,
      tradeCount: idx + 1,
    });
  });
  if (curve.length === 1) curve.push({ t: "now", equity: start, ddPct: 0, tradeCount: 0 });

  return {
    realizedToday: Number(realizedToday.toFixed(2)),
    tradesToday,
    openRisk: Number(openRisk.toFixed(2)),
    closedCount: closed.length,
    wins,
    winRate: closed.length ? (wins / closed.length) * 100 : 0,
    profitFactor,
    avgMaeDollars,
    worstMaeDollars,
    maxDrawdownDollars: Number(maxDrawdownDollars.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    equity: Number(running.toFixed(2)),
    startingBalance: start,
    openTrades,
    curve,
  };
}

function computeRMultiple(trade, exitPrice) {
  const entry = Number(trade.entry_price);
  const stop = Number(trade.stop_price);
  const exit = Number(exitPrice);
  const riskPts = Math.abs(entry - stop);
  if (!Number.isFinite(riskPts) || riskPts <= 0) return 0;
  const dir = trade.side === "long" ? 1 : -1;
  return Number((((exit - entry) * dir) / riskPts).toFixed(2));
}

export async function reconcileBrokerForAccount(base44, settings, { existingSnapshot } = {}) {
  if (settings.environment === "paper_sim") {
    await base44.entities.LabAccount.update(settings.id, { last_sync_at: new Date().toISOString() });
    return { ok: true, positions: [], balance: null, closed: 0, snapshot: null };
  }

  const snap = existingSnapshot ?? (await fetchBrokerSnapshot(settings));
  const fills = await listFills(snap.env, snap.token).catch(() => []);
  const liveContracts = new Set(snap.positions.map((p) => String(p.contractId)));
  const openTrades = await base44.entities.Trade.filter({ status: "open" });

  let closed = 0;
  for (const trade of openTrades) {
    if (trade.environment !== snap.env) continue;
    if (!trade.broker_contract_id || liveContracts.has(String(trade.broker_contract_id))) continue;

    const brokerFill = findExitFill(fills, trade);
    let exitPrice = brokerFill?.price ?? null;
    let fillNote = brokerFill ? `closed at broker (${brokerFill.source})` : "closed at broker (estimated fill)";

    if (exitPrice == null) {
      const market = await loadCandles(trade.instrument);
      exitPrice = market.candles[market.candles.length - 1]?.close ?? Number(trade.entry_price);
    }

    const pnl = calculatePnl({
      side: trade.side,
      entryPrice: trade.entry_price,
      exitPrice,
      qty: trade.qty,
      instrument: trade.instrument,
    });

    await base44.entities.Trade.update(trade.id, {
      status: "closed",
      exit_price: Number(exitPrice.toFixed(2)),
      pnl,
      r_multiple: computeRMultiple(trade, exitPrice),
      closed_at: brokerFill?.timestamp ?? new Date().toISOString(),
      notes: `${trade.notes ?? ""} · ${fillNote}`.trim(),
    });
    closed += 1;
  }

  await base44.entities.LabAccount.update(settings.id, { last_sync_at: new Date().toISOString() });
  return { ok: true, positions: snap.positions, balance: snap.balance, closed, snapshot: snap };
}

export async function flattenTradeForAccount(base44, settings, trade, { reason = "flattened from desk" } = {}) {
  if (trade.environment === "paper_sim") {
    const market = await loadCandles(trade.instrument);
    const exitPrice = market.candles[market.candles.length - 1]?.close ?? Number(trade.entry_price);
    const pnl = calculatePnl({
      side: trade.side,
      entryPrice: trade.entry_price,
      exitPrice,
      qty: trade.qty,
      instrument: trade.instrument,
    });
    await base44.entities.Trade.update(trade.id, {
      status: "closed",
      exit_price: Number(exitPrice.toFixed(2)),
      pnl,
      r_multiple: computeRMultiple(trade, exitPrice),
      closed_at: new Date().toISOString(),
      notes: `${trade.notes ?? ""} · ${reason} (paper sim)`.trim(),
    });
    return { ok: true, pnl, exitPrice: Number(exitPrice.toFixed(2)) };
  }

  const decrypted = await decryptSettingsCredentials(settings);
  const env = trade.environment === "live" ? "live" : "demo";
  const token = await authenticate(env, decrypted);

  // Cancel lingering bracket legs first to avoid orphan fills during liquidation.
  if (trade.stop_order_id) {
    await cancelOrder(env, token, trade.stop_order_id).catch(() => null);
  }
  if (trade.target_order_id) {
    await cancelOrder(env, token, trade.target_order_id).catch(() => null);
  }

  if (trade.broker_contract_id && trade.broker_account_id) {
    await liquidatePosition(env, token, {
      accountId: trade.broker_account_id,
      contractId: trade.broker_contract_id,
    });
  }

  const fills = await listFills(env, token).catch(() => []);
  const brokerFill = findExitFill(fills, trade);
  let exitPrice = brokerFill?.price ?? null;
  let fillNote = brokerFill ? `${reason} (${brokerFill.source})` : `${reason} (estimated fill)`;

  if (exitPrice == null) {
    const market = await loadCandles(trade.instrument);
    exitPrice = market.candles[market.candles.length - 1]?.close ?? Number(trade.entry_price);
  }

  const pnl = calculatePnl({
    side: trade.side,
    entryPrice: trade.entry_price,
    exitPrice,
    qty: trade.qty,
    instrument: trade.instrument,
  });

  await base44.entities.Trade.update(trade.id, {
    status: "closed",
    exit_price: Number(exitPrice.toFixed(2)),
    pnl,
    r_multiple: computeRMultiple(trade, exitPrice),
    closed_at: brokerFill?.timestamp ?? new Date().toISOString(),
    notes: `${trade.notes ?? ""} · ${fillNote}`.trim(),
  });

  return { ok: true, pnl, exitPrice: Number(exitPrice.toFixed(2)) };
}

/**
 * Emergency Kill Switch:
 * 1. Immediately stops the bot & disables auto_execute.
 * 2. Cancels working Tradovate orders (if broker linked).
 * 3. Flattens all open positions (both Paper Simulator and Tradovate).
 * 4. Logs an audit Signal entry.
 */
export async function emergencyKillSwitchForAccount(base44, settings) {
  await base44.entities.LabAccount.update(settings.id, {
    bot_status: "stopped",
    auto_execute: false,
  });

  const errors = [];
  let cancelledOrders = 0;

  if (settings.environment !== "paper_sim") {
    try {
      const decrypted = await decryptSettingsCredentials(settings);
      if (!missingCredentials(decrypted).length) {
        const env = settings.environment === "live" ? "live" : "demo";
        const token = await authenticate(env, decrypted);
        const orders = await listOrders(env, token).catch(() => []);
        const working = orders.filter((o) => o?.ordStatus === "Working" || o?.ordStatus === "Accepted");
        for (const order of working) {
          await cancelOrder(env, token, order.id).catch((err) => errors.push(`Cancel #${order.id}: ${err.message}`));
          cancelledOrders += 1;
        }
      }
    } catch (error) {
      errors.push(`Broker order cancel: ${error.message}`);
    }
  }

  const openTrades = await base44.entities.Trade.filter({ status: "open" });
  let flattenedCount = 0;
  for (const trade of openTrades) {
    try {
      await flattenTradeForAccount(base44, settings, trade, { reason: "Emergency Kill Switch" });
      flattenedCount += 1;
    } catch (error) {
      errors.push(`Flatten ${trade.instrument}: ${error.message}`);
    }
  }

  await base44.entities.Signal.create({
    strategy_id: "kill_switch",
    strategy_name: "Emergency Kill Switch",
    instrument: openTrades[0]?.instrument ?? "ALL",
    side: "long",
    price: 0,
    reason: `Halted bot, cancelled ${cancelledOrders} working order(s), flattened ${flattenedCount} open position(s).`,
    status: errors.length ? "rejected" : "filled",
    note: errors.length ? errors.join(" · ") : "Account is flat and bot is stopped.",
    source: settings.environment,
  }).catch(() => null);

  const decryptedForAlert = await decryptSettingsCredentials(settings).catch(() => settings);
  await sendTradeAlert(decryptedForAlert, {
    title: "Emergency Kill Switch Triggered",
    body: `Bot halted. Cancelled ${cancelledOrders} order(s) and flattened ${flattenedCount} position(s).${
      errors.length ? `\nWarnings: ${errors.join(" · ")}` : ""
    }`,
    tone: "danger",
  }).catch(() => null);

  return { ok: errors.length === 0, flattenedCount, cancelledOrders, errors };
}

/**
 * Updates open paper_sim positions against recent candles:
 * tracks live MAE/MFE drawdown, moves stop to breakeven if configured, and triggers simulated Stop/Target/Cutoff exits.
 */
async function manageOpenPaperTrades(base44, settings, openTrades, strategiesById, candleCache, provider, providerKey) {
  const paperOpen = openTrades.filter((t) => t.environment === "paper_sim");
  if (!paperOpen.length) return { closedCount: 0, closedPnl: 0 };

  const nowEtMin = etMinutes(new Date());
  const cutoffMin = parseTimeMinutes(settings.flatten_at || "15:55");
  let closedCount = 0;
  let closedPnl = 0;

  for (const trade of paperOpen) {
    const strategy = strategiesById.get(String(trade.strategy_id));
    const tf = strategy?.timeframe || "5m";
    const cacheKey = `${trade.instrument}:${tf}`;
    let market = candleCache.get(cacheKey);
    if (!market) {
      market = await loadCandles(trade.instrument, { timeframe: tf, provider, apiKey: providerKey });
      candleCache.set(cacheKey, market);
    }
    const candles = market.candles;
    if (!candles.length) continue;

    const atrArr = strategy?.trailing_stop ? atrSeries(candles, Number(strategy.atr_period) || 14) : [];
    const openedMs = trade.opened_at ? Date.parse(trade.opened_at) : 0;
    const startIdx = candles.findIndex((c) => !openedMs || c.t >= openedMs);
    const firstBarIdx = startIdx === -1 ? candles.length - 1 : startIdx;

    const entry = Number(trade.entry_price);
    let stop = Number(trade.stop_price);
    const target = Number(trade.target_price);
    const pv = POINT_VALUE[trade.instrument] ?? 1;
    const qty = Number(trade.qty) || 1;
    const dir = trade.side === "long" ? 1 : -1;
    const riskPts = Math.abs(entry - stop);
    const atrMult = Number(strategy?.atr_multiplier) || 1.5;

    let maePts = Number(trade.mae_points) || 0;
    let mfePts = Number(trade.mfe_points) || 0;
    let exitPrice = null;
    let exitReason = null;
    let exitTime = null;

    for (let idx = firstBarIdx; idx < candles.length; idx++) {
      const bar = candles[idx];
      const adversePts = dir === 1 ? Math.max(0, entry - bar.low) : Math.max(0, bar.high - entry);
      const favorablePts = dir === 1 ? Math.max(0, bar.high - entry) : Math.max(0, entry - bar.low);
      if (adversePts > maePts) maePts = adversePts;
      if (favorablePts > mfePts) mfePts = favorablePts;

      const stopHit = dir === 1 ? bar.low <= stop : bar.high >= stop;
      const targetHit = dir === 1 ? bar.high >= target : bar.low <= target;

      if (stopHit && targetHit) {
        // Conservative collision policy: assume stop filled first when both touched in same bar.
        exitPrice = stop;
        exitReason = "Paper stop hit (stop/target same-bar conservative)";
        exitTime = new Date(bar.t).toISOString();
        break;
      }
      if (stopHit) {
        exitPrice = stop;
        exitReason = stop === entry ? "Paper breakeven stop hit" : "Paper stop loss hit";
        exitTime = new Date(bar.t).toISOString();
        break;
      }
      if (targetHit) {
        exitPrice = target;
        exitReason = "Paper profit target hit";
        exitTime = new Date(bar.t).toISOString();
        break;
      }

      // Causal breakeven & ATR trailing stop adjustments for subsequent bars
      const beR = Number(strategy?.breakeven_r) || 0;
      if (beR > 0 && riskPts > 0 && favorablePts >= riskPts * beR) {
        if (dir === 1 && stop < entry) stop = entry;
        if (dir === -1 && stop > entry) stop = entry;
      }
      if (strategy?.trailing_stop && atrArr[idx] > 0) {
        const trailDist = atrArr[idx] * atrMult;
        if (dir === 1) {
          const candidate = roundTick(bar.close - trailDist, trade.instrument);
          if (candidate > stop) stop = candidate;
        } else {
          const candidate = roundTick(bar.close + trailDist, trade.instrument);
          if (candidate < stop) stop = candidate;
        }
      }
    }

    // Auto-flatten at cutoff if enabled and overnight is not allowed
    if (exitPrice == null && settings.auto_flatten_at_cutoff && nowEtMin >= cutoffMin && !strategy?.overnight_allowed) {
      exitPrice = candles[candles.length - 1].close;
      exitReason = `Auto-flattened at ${settings.flatten_at || "15:55"} ET cutoff`;
      exitTime = new Date().toISOString();
    }

    const maeDollars = Number((maePts * pv * qty).toFixed(2));
    const mfeDollars = Number((mfePts * pv * qty).toFixed(2));

    if (exitPrice != null) {
      const pnl = calculatePnl({
        side: trade.side,
        entryPrice: entry,
        exitPrice,
        qty,
        instrument: trade.instrument,
      });
      await base44.entities.Trade.update(trade.id, {
        status: "closed",
        stop_price: roundTick(stop, trade.instrument),
        exit_price: roundTick(exitPrice, trade.instrument),
        pnl,
        r_multiple: computeRMultiple(trade, exitPrice),
        mae_points: Number(maePts.toFixed(2)),
        mae_dollars: maeDollars,
        mfe_points: Number(mfePts.toFixed(2)),
        mfe_dollars: mfeDollars,
        closed_at: exitTime ?? new Date().toISOString(),
        notes: `${trade.notes ?? ""} · ${exitReason}`.trim(),
      });
      await sendTradeAlert(settings, {
        title: `Paper Trade Closed · ${trade.instrument}`,
        body: `${exitReason}\n${trade.side.toUpperCase()} ${qty} ${trade.instrument} @ ${entry} → ${roundTick(exitPrice, trade.instrument)}\nP&L: ${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)} · MAE: -$${maeDollars.toFixed(2)}`,
        tone: pnl >= 0 ? "profit" : "warning",
      }).catch(() => null);
      closedCount += 1;
      closedPnl += pnl;
    } else {
      const lastClose = candles[candles.length - 1].close;
      const unrealized = calculatePnl({
        side: trade.side,
        entryPrice: entry,
        exitPrice: lastClose,
        qty,
        instrument: trade.instrument,
      });
      await base44.entities.Trade.update(trade.id, {
        stop_price: roundTick(stop, trade.instrument),
        pnl: unrealized,
        mae_points: Number(maePts.toFixed(2)),
        mae_dollars: maeDollars,
        mfe_points: Number(mfePts.toFixed(2)),
        mfe_dollars: mfeDollars,
      });
    }
  }

  return { closedCount, closedPnl };
}

export async function executeCycleForAccount(base44, settings, { requireRunning = false } = {}) {
  if (requireRunning && settings.bot_status !== "running") {
    return {
      skipped: true,
      reason: "Bot is stopped",
      results: [],
      autoExecute: settings.auto_execute,
      environment: settings.environment,
      brokerError: null,
    };
  }

  const lockKey = String(settings.id);
  if (activeCycles.has(lockKey)) {
    return {
      skipped: true,
      reason: "A scan cycle is already running for this account",
      results: [],
      autoExecute: settings.auto_execute,
      environment: settings.environment,
      brokerError: null,
    };
  }

  activeCycles.add(lockKey);
  try {
    const isPaperSim = settings.environment === "paper_sim";
    const decrypted = await decryptSettingsCredentials(settings).catch(() => settings);
    let brokerSnap = null;
    let brokerError = null;

    if (!isPaperSim && settings.auto_execute) {
      const missing = missingCredentials(decrypted);
      if (missing.length) {
        brokerError = `Missing Tradovate credentials: ${missing.join(", ")}`;
      } else {
        try {
          const reconciled = await reconcileBrokerForAccount(base44, settings);
          brokerSnap = reconciled.snapshot;
          if (!brokerSnap.accountId || !brokerSnap.accountName) {
            throw new Error("No Tradovate account found for these credentials");
          }
        } catch (error) {
          brokerError = error.message;
        }
      }
    }

    const [strategies, allStrategies, initialTrades] = await Promise.all([
      base44.entities.Strategy.filter({ status: "active" }),
      base44.entities.Strategy.list("-created_date", 100),
      base44.entities.Trade.list("-created_date", 300),
    ]);

    const strategiesById = new Map(allStrategies.map((s) => [String(s.id), s]));
    const candleCache = new Map();
    const provider = settings.market_data_provider || "default";
    const providerKey = getProviderSecret(provider);

    // Step 1: Manage open internal paper trades (stops, targets, trailing stop, MAE/MFE, auto-flatten).
    const initialOpen = initialTrades.filter((t) => t.status === "open");
    const paperMgmt = await manageOpenPaperTrades(
      base44,
      decrypted,
      initialOpen,
      strategiesById,
      candleCache,
      provider,
      providerKey,
    );

    // Step 2: Optional auto-flatten for open broker positions when past cutoff time.
    if (!isPaperSim && settings.auto_flatten_at_cutoff && etMinutes(new Date()) >= parseTimeMinutes(settings.flatten_at || "15:55")) {
      for (const trade of initialOpen) {
        if (trade.environment === "paper_sim") continue;
        const strat = strategiesById.get(String(trade.strategy_id));
        if (strat?.overnight_allowed) continue;
        await flattenTradeForAccount(base44, settings, trade, {
          reason: `Auto-flattened at ${settings.flatten_at || "15:55"} ET cutoff`,
        }).catch(() => null);
      }
    }

    const trades = paperMgmt.closedCount > 0 ? await base44.entities.Trade.list("-created_date", 300) : initialTrades;
    const stats = summarizeTrades(trades, settings);
    let tradesToday = stats.tradesToday;
    const realizedToday = stats.realizedToday;
    const openStrategyIds = new Set(stats.openTrades.map((t) => String(t.strategy_id || "")));
    const openInstruments = new Set(stats.openTrades.map((t) => String(t.instrument || "")));

    if (brokerSnap?.positions?.length) {
      for (const pos of brokerSnap.positions) {
        if (pos.name) {
          for (const root of Object.keys(POINT_VALUE)) {
            if (String(pos.name).startsWith(root)) openInstruments.add(root);
          }
        }
      }
    }

    const equity = isPaperSim
      ? stats.equity
      : Number(brokerSnap?.balance) || Number(settings.starting_balance) || 2000;
    const results = [];
    let latestGate = guardrails({ settings, tradesToday, realizedToday });
    let lossLimitAlerted = false;

    for (const strategy of strategies) {
      const tf = strategy.timeframe || "5m";
      const cacheKey = `${strategy.instrument}:${tf}`;
      let market = candleCache.get(cacheKey);
      if (!market) {
        market = await loadCandles(strategy.instrument, { timeframe: tf, provider, apiKey: providerKey });
        candleCache.set(cacheKey, market);
      }

      const reading = evaluateStrategy({ candles: market.candles, strategy });

      if (!reading.side) {
        results.push({ strategy: strategy.name, action: "no signal", detail: reading.reason });
        continue;
      }

      // Bar-level idempotency: never trigger twice on the same candle.
      const lastSignalMs = strategy.last_signal_at ? Date.parse(strategy.last_signal_at) : 0;
      if (reading.candleTime && Number.isFinite(lastSignalMs) && lastSignalMs >= reading.candleTime) {
        results.push({
          strategy: strategy.name,
          action: "skipped",
          detail: "Already evaluated signal on this candle",
        });
        continue;
      }

      const pointValue = POINT_VALUE[strategy.instrument] ?? 1;
      const maxCap = Math.max(1, Math.floor(Number(strategy.max_contracts) || 1));
      const fixedQty = Math.floor(Number(strategy.fixed_contracts) || 0);
      const qty =
        fixedQty > 0
          ? Math.min(fixedQty, maxCap)
          : sizeContracts({
              equity,
              riskPercent: strategy.risk_percent,
              stopPoints: reading.stopDistance,
              pointValue,
              maxContracts: maxCap,
            });

      const base = {
        strategy_id: strategy.id,
        strategy_name: strategy.name,
        instrument: strategy.instrument,
        side: reading.side,
        price: Number(reading.price.toFixed(2)),
        reason: reading.reason,
        source: isPaperSim ? `paper sim · ${market.source}` : market.source,
      };

      // Re-evaluate guardrails inside the loop so mid-cycle fills cannot breach daily limits.
      latestGate = guardrails({ settings, tradesToday, realizedToday });
      if (latestGate.blocked) {
        await base44.entities.Signal.create({ ...base, status: "skipped", note: latestGate.reasons.join(" · ") });
        results.push({ strategy: strategy.name, action: "blocked", detail: latestGate.reasons.join(" · ") });
        if (!lossLimitAlerted && latestGate.reasons.some((r) => r.startsWith("Daily loss limit"))) {
          lossLimitAlerted = true;
          await sendTradeAlert(decrypted, {
            title: "Daily Loss Limit Triggered",
            body: `Trading halted for today: ${latestGate.reasons.join(" · ")}`,
            tone: "danger",
          }).catch(() => null);
        }
        continue;
      }

      // Duplicate position guard: never stack positions on the same strategy or instrument.
      if (openStrategyIds.has(String(strategy.id)) || openInstruments.has(String(strategy.instrument))) {
        const note = `Position already open on ${strategy.instrument}`;
        await base44.entities.Signal.create({ ...base, status: "skipped", note });
        results.push({ strategy: strategy.name, action: "blocked", detail: note });
        continue;
      }

      if (!qty) {
        const note = `Risk per contract (${reading.stopDistance.toFixed(2)} pts) exceeds the ${strategy.risk_percent}% budget`;
        await base44.entities.Signal.create({ ...base, status: "skipped", note });
        results.push({ strategy: strategy.name, action: "blocked", detail: note });
        continue;
      }

      if (!settings.auto_execute) {
        await base44.entities.Signal.create({ ...base, status: "pending", note: "Execution is off — signal only" });
        await base44.entities.Strategy.update(strategy.id, { last_signal_at: new Date().toISOString() });
        results.push({ strategy: strategy.name, action: "signal only", detail: reading.reason });
        continue;
      }

      const stopPrice = roundTick(
        reading.side === "long" ? reading.price - reading.stopDistance : reading.price + reading.stopDistance,
        strategy.instrument,
      );
      const targetPrice = roundTick(
        reading.side === "long"
          ? reading.price + reading.stopDistance * (Number(strategy.reward_ratio) || 2)
          : reading.price - reading.stopDistance * (Number(strategy.reward_ratio) || 2),
        strategy.instrument,
      );
      const expectedMae = estimateExpectedMae({
        atrValue: reading.atr,
        stopDistance: reading.stopDistance,
        pointValue,
        qty,
      });

      // INTERNAL PAPER SIMULATOR EXECUTION (no Tradovate API required)
      if (isPaperSim) {
        const contractName = strategy.contract?.trim() || `${strategy.instrument}-SIM`;
        await base44.entities.Trade.create({
          ...base,
          contract_name: contractName,
          qty,
          entry_price: roundTick(reading.price, strategy.instrument),
          stop_price: stopPrice,
          target_price: targetPrice,
          status: "open",
          environment: "paper_sim",
          mae_points: 0,
          mae_dollars: 0,
          mfe_points: 0,
          mfe_dollars: 0,
          expected_mae: expectedMae,
          opened_at: new Date().toISOString(),
          notes: `${qty} ${contractName} simulated bracket (paper_sim · est. MAE $${expectedMae})`,
        });

        await base44.entities.Signal.create({
          ...base,
          status: "filled",
          note: `Simulated ${reading.side.toUpperCase()} ${qty} ${contractName} @ ${reading.price.toFixed(2)}`,
        });
        await base44.entities.Strategy.update(strategy.id, { last_signal_at: new Date().toISOString() });

        tradesToday += 1;
        openStrategyIds.add(String(strategy.id));
        openInstruments.add(String(strategy.instrument));
        results.push({
          strategy: strategy.name,
          action: "order placed",
          detail: `SIM ${reading.side.toUpperCase()} ${qty} ${contractName}`,
        });
        await sendTradeAlert(decrypted, {
          title: `Paper Sim Order · ${strategy.instrument}`,
          body: `${reading.side.toUpperCase()} ${qty} ${contractName} @ ${reading.price.toFixed(2)}\nStop: ${stopPrice} · Target: ${targetPrice} · Est. MAE: ~$${expectedMae}\nStrategy: ${strategy.name}`,
          tone: "info",
        }).catch(() => null);
        continue;
      }

      // TRADOVATE DEMO / LIVE EXECUTION
      // Hard safety gate: NEVER route real/demo broker orders on simulated or stale market data.
      if (market.source !== "market feed" || market.stale) {
        const note =
          market.source !== "market feed"
            ? `Order blocked: simulated fallback feed (${market.feedError ?? "live feed unavailable"})`
            : "Order blocked: market feed is stale (>20m old)";
        await base44.entities.Signal.create({ ...base, status: "skipped", note });
        results.push({ strategy: strategy.name, action: "blocked", detail: note });
        continue;
      }

      if (brokerError || !brokerSnap) {
        await base44.entities.Signal.create({ ...base, status: "rejected", note: brokerError ?? "Broker not connected" });
        results.push({ strategy: strategy.name, action: "rejected", detail: brokerError ?? "Broker not connected" });
        continue;
      }

      try {
        const contract = await resolveContract(brokerSnap.env, brokerSnap.token, strategy.instrument, strategy.contract);
        const action = reading.side === "long" ? "Buy" : "Sell";
        const exitAction = reading.side === "long" ? "Sell" : "Buy";

        const bracket = await placeBracketOrder(brokerSnap.env, brokerSnap.token, {
          accountSpec: brokerSnap.accountName,
          accountId: brokerSnap.accountId,
          symbol: contract.name,
          action,
          exitAction,
          qty,
          stopPrice,
          targetPrice,
        });

        const fills = await listFills(brokerSnap.env, brokerSnap.token).catch(() => []);
        const entryFill = findFillForOrder(fills, bracket?.orderId);
        const recordedEntryPrice = entryFill?.price ?? reading.price;

        await base44.entities.Trade.create({
          ...base,
          contract_name: contract.name,
          qty,
          entry_price: Number(recordedEntryPrice.toFixed(2)),
          stop_price: stopPrice,
          target_price: targetPrice,
          status: "open",
          environment: brokerSnap.env,
          broker_account_id: String(brokerSnap.accountId),
          broker_contract_id: String(contract.id),
          entry_order_id: String(bracket?.orderId ?? ""),
          target_order_id: String(bracket?.oso1Id ?? ""),
          stop_order_id: String(bracket?.oso2Id ?? ""),
          expected_mae: expectedMae,
          opened_at: entryFill?.timestamp ?? new Date().toISOString(),
          notes: `${qty} ${contract.name} OCO bracket via ${brokerSnap.env}`,
        });

        await base44.entities.Signal.create({
          ...base,
          status: "filled",
          note: `${qty} ${contract.name} OCO bracket placed`,
        });
        await base44.entities.Strategy.update(strategy.id, { last_signal_at: new Date().toISOString() });

        tradesToday += 1;
        openStrategyIds.add(String(strategy.id));
        openInstruments.add(String(strategy.instrument));
        results.push({ strategy: strategy.name, action: "order placed", detail: `${action} ${qty} ${contract.name} (OCO)` });
        await sendTradeAlert(decrypted, {
          title: `Order Placed (${brokerSnap.env.toUpperCase()}) · ${contract.name}`,
          body: `${action} ${qty} ${contract.name} @ ${Number(recordedEntryPrice).toFixed(2)}\nStop: ${stopPrice} · Target: ${targetPrice}\nStrategy: ${strategy.name}`,
          tone: "info",
        }).catch(() => null);
      } catch (error) {
        await base44.entities.Signal.create({ ...base, status: "rejected", note: error.message });
        results.push({ strategy: strategy.name, action: "rejected", detail: error.message });
        await sendTradeAlert(decrypted, {
          title: `Order Rejected · ${strategy.instrument}`,
          body: `${strategy.name}: ${error.message}`,
          tone: "warning",
        }).catch(() => null);
      }
    }

    await base44.entities.LabAccount.update(settings.id, {
      last_scan_at: new Date().toISOString(),
      last_error: brokerError ?? "",
    });

    return {
      skipped: false,
      results,
      paperClosed: paperMgmt.closedCount,
      gate: latestGate,
      autoExecute: settings.auto_execute,
      environment: settings.environment,
      brokerError,
    };
  } finally {
    activeCycles.delete(lockKey);
  }
}
