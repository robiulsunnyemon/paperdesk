import { decryptSettingsCredentials } from "@/lib/crypto.server";
import { evaluate, loadCandles } from "@/lib/market.server";
import { POINT_VALUE, calculatePnl, guardrails, roundTick, sizeContracts, todayKey } from "@/lib/risk";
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
  listPositions,
  missingCredentials,
  placeBracketOrder,
  resolveContract,
} from "@/lib/tradovate.server";

export const ACCOUNT_DEFAULTS = {
  environment: "demo",
  starting_balance: 2000,
  daily_loss_limit: 100,
  max_trades_per_day: 4,
  flatten_at: "15:55",
  bot_status: "stopped",
  auto_execute: false,
};

// In-memory per-account execution lock prevents overlapping cycles in the same worker isolate.
const activeCycles = new Set();

export async function loadSettings(base44) {
  const rows = await base44.entities.LabAccount.list();
  if (rows.length) return rows[0];
  return base44.entities.LabAccount.create(ACCOUNT_DEFAULTS);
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
  const openTrades = trades.filter((t) => t.status === "open");
  const openRisk = openTrades.reduce((sum, t) => {
    const perPoint = POINT_VALUE[t.instrument] ?? 1;
    return sum + Math.abs((Number(t.entry_price) || 0) - (Number(t.stop_price) || 0)) * (Number(t.qty) || 0) * perPoint;
  }, 0);

  const start = Number(settings.starting_balance) || 0;
  const ordered = [...closed].sort((a, b) => new Date(a.closed_at) - new Date(b.closed_at));
  let running = start;
  const curve = [{ t: "start", equity: start }];
  for (const trade of ordered) {
    running += Number(trade.pnl) || 0;
    curve.push({ t: trade.closed_at, equity: Number(running.toFixed(2)) });
  }
  if (curve.length === 1) curve.push({ t: "now", equity: start });

  return {
    realizedToday: Number(realizedToday.toFixed(2)),
    tradesToday,
    openRisk: Number(openRisk.toFixed(2)),
    closedCount: closed.length,
    wins,
    winRate: closed.length ? (wins / closed.length) * 100 : 0,
    equity: Number(running.toFixed(2)),
    openTrades,
    curve,
  };
}

export async function reconcileBrokerForAccount(base44, settings, { existingSnapshot } = {}) {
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
      closed_at: brokerFill?.timestamp ?? new Date().toISOString(),
      notes: `${trade.notes ?? ""} · ${fillNote}`.trim(),
    });
    closed += 1;
  }

  await base44.entities.LabAccount.update(settings.id, { last_sync_at: new Date().toISOString() });
  return { ok: true, positions: snap.positions, balance: snap.balance, closed, snapshot: snap };
}

export async function flattenTradeForAccount(base44, settings, trade) {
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
  let fillNote = brokerFill ? `flattened from desk (${brokerFill.source})` : "flattened from desk (estimated fill)";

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
    closed_at: brokerFill?.timestamp ?? new Date().toISOString(),
    notes: `${trade.notes ?? ""} · ${fillNote}`.trim(),
  });

  return { ok: true, pnl, exitPrice: Number(exitPrice.toFixed(2)) };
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
    const decrypted = await decryptSettingsCredentials(settings);
    let brokerSnap = null;
    let brokerError = null;

    if (settings.auto_execute) {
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

    const [strategies, trades] = await Promise.all([
      base44.entities.Strategy.filter({ status: "active" }),
      base44.entities.Trade.list("-created_date", 300),
    ]);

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

    const equity = Number(brokerSnap?.balance) || Number(settings.starting_balance) || 2000;
    const results = [];
    let latestGate = guardrails({ settings, tradesToday, realizedToday });

    for (const strategy of strategies) {
      const market = await loadCandles(strategy.instrument);
      const reading = evaluate({
        candles: market.candles,
        fastEma: strategy.fast_ema,
        slowEma: strategy.slow_ema,
        atrPeriod: strategy.atr_period,
        atrMultiplier: strategy.atr_multiplier,
      });

      if (!reading.side) {
        results.push({ strategy: strategy.name, action: "no signal", detail: reading.reason });
        continue;
      }

      // Bar-level idempotency: never trigger twice on the same 5-minute candle.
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
      const qty = sizeContracts({
        equity,
        riskPercent: strategy.risk_percent,
        stopPoints: reading.stopDistance,
        pointValue,
        maxContracts: strategy.max_contracts,
      });

      const base = {
        strategy_id: strategy.id,
        strategy_name: strategy.name,
        instrument: strategy.instrument,
        side: reading.side,
        price: Number(reading.price.toFixed(2)),
        reason: reading.reason,
        source: market.source,
      };

      // Re-evaluate guardrails inside the loop so mid-cycle fills cannot breach daily limits.
      latestGate = guardrails({ settings, tradesToday, realizedToday });
      if (latestGate.blocked) {
        await base44.entities.Signal.create({ ...base, status: "skipped", note: latestGate.reasons.join(" · ") });
        results.push({ strategy: strategy.name, action: "blocked", detail: latestGate.reasons.join(" · ") });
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

        // Atomic OSO entry + OCO Take Profit / Stop Loss bracket order at Tradovate.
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
      } catch (error) {
        await base44.entities.Signal.create({ ...base, status: "rejected", note: error.message });
        results.push({ strategy: strategy.name, action: "rejected", detail: error.message });
      }
    }

    await base44.entities.LabAccount.update(settings.id, {
      last_scan_at: new Date().toISOString(),
      last_error: brokerError ?? "",
    });

    return {
      skipped: false,
      results,
      gate: latestGate,
      autoExecute: settings.auto_execute,
      environment: settings.environment,
      brokerError,
    };
  } finally {
    activeCycles.delete(lockKey);
  }
}
