import { DEFAULT_WATCHED_LEVELS } from "@/lib/indicators";
import { loadSettings } from "@/lib/bot-engine.server";

export const DEMO_TAG = "__demo_seed__";
export const DEMO_MARKER = "[demo-seed]";

function recentTradingDayIso(businessDaysAgo, hourEt, minuteEt) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0));
  let remaining = businessDaysAgo;
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() - 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) remaining -= 1;
  }
  // If today is weekend and businessDaysAgo === 0, step back to Friday
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(hourEt).padStart(2, "0");
  const mi = String(minuteEt).padStart(2, "0");
  // Standard ET offset (-05:00 in winter; gives exact ET hour in Analytics heatmap)
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:00-05:00`).toISOString();
}

function isDemoRecord(item) {
  if (!item) return false;
  if (Array.isArray(item.tags) && item.tags.includes(DEMO_TAG)) return true;
  if (typeof item.notes === "string" && item.notes.includes(DEMO_MARKER)) return true;
  if (typeof item.note === "string" && item.note.includes(DEMO_MARKER)) return true;
  if (typeof item.description === "string" && item.description.includes(DEMO_MARKER)) return true;
  if (typeof item.summary === "string" && item.summary.includes(DEMO_MARKER)) return true;
  return false;
}

export async function clearDemoDataForAccount(base44) {
  const [trades, signals, strategies, sources] = await Promise.all([
    base44.entities.Trade.list("-created_date", 500),
    base44.entities.Signal.list("-created_date", 200),
    base44.entities.Strategy.list("-created_date", 100),
    base44.entities.KnowledgeSource.list("-created_date", 100),
  ]);

  const counts = { trades: 0, signals: 0, strategies: 0, sources: 0 };

  for (const t of trades) {
    if (!isDemoRecord(t)) continue;
    await base44.entities.Trade.delete(t.id).catch(() => null);
    counts.trades += 1;
  }
  for (const s of signals) {
    if (!isDemoRecord(s)) continue;
    await base44.entities.Signal.delete(s.id).catch(() => null);
    counts.signals += 1;
  }
  for (const st of strategies) {
    if (!isDemoRecord(st)) continue;
    await base44.entities.Strategy.delete(st.id).catch(() => null);
    counts.strategies += 1;
  }
  for (const src of sources) {
    if (!isDemoRecord(src)) continue;
    await base44.entities.KnowledgeSource.delete(src.id).catch(() => null);
    counts.sources += 1;
  }

  return { ok: true, deleted: counts };
}

export async function seedDemoDataForAccount(base44) {
  // Always clean previous demo records first so seeding is 100% idempotent.
  await clearDemoDataForAccount(base44);

  const settings = await loadSettings(base44);
  const existingToken = settings.tv_webhook_token;
  let webhookToken = existingToken;
  if (!webhookToken) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(18));
    webhookToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  await base44.entities.LabAccount.update(settings.id, {
    environment: "paper_sim",
    paper_balance: 500,
    daily_loss_limit: 150,
    max_trades_per_day: 4,
    flatten_at: "15:55",
    auto_flatten_at_cutoff: true,
    bot_status: "running",
    auto_execute: true,
    tv_webhook_token: webhookToken,
    last_scan_at: new Date().toISOString(),
  });

  // 1. Library Knowledge Sources
  const srcKeyLevels = await base44.entities.KnowledgeSource.create({
    title: "SpacemanBTC Key Levels Playbook",
    kind: "trader",
    author: "SpacemanBTC",
    twitter: "@SpacemanBTC",
    summary: `Intraday futures execution anchored to Daily Open, Prev Day/Week High-Low, 4H, and Asia/London/NY session extremes. ${DEMO_MARKER}`,
    rules:
      "1. Mark Daily Open, Prev Day High/Low, Prev 4H High/Low, and Asia/London/NY session levels before 08:15 ET.\n2. Wait for a liquidity sweep through a watched key level and a closed-candle reclaim.\n3. Confirm momentum with rising volume; avoid mid-range chop.\n4. Hard stop beyond sweep wick (1.2x-1.5x ATR); scale out or exit before 11:50 ET.",
    tags: [DEMO_TAG, "key-levels", "nq", "session"],
  });

  const srcOrb = await base44.entities.KnowledgeSource.create({
    title: "DTR Opening Range Breakout (ORB)",
    kind: "tutorial",
    author: "DTR Trading",
    reddit: "r/Daytrading",
    summary: `Pre-market 3/3 trend alignment paired with 09:30-09:45 ET Opening Range breakouts and strict 1% risk caps. ${DEMO_MARKER}`,
    rules:
      "1. Score pre-market conditions (prior daily candle, rising volume, overnight gap).\n2. Wait for the 09:30-09:45 ET range to lock.\n3. Enter high-volume breakout aligned with VWAP; stop at ORB midpoint or setup candle extreme.\n4. Target minimum 2:1 R:R and cap risk at 1% per trade.",
    tags: [DEMO_TAG, "orb", "risk-management"],
  });

  const srcTrendline = await base44.entities.KnowledgeSource.create({
    title: "Tori Trades 4H Trendline Framework",
    kind: "book",
    author: "Tori Trades",
    twitter: "@toritradez",
    summary: `Higher-timeframe 4H trendlines aligned with Daily levels and 20-period MA confirmation before lower-timeframe entries. ${DEMO_MARKER}`,
    rules:
      "1. Draw 4H trendlines connecting clean higher lows or lower highs within Daily context.\n2. Confirm directional bias with 20-period moving average.\n3. Execute confirmed break with volume; never hold intraday setups overnight.",
    tags: [DEMO_TAG, "trendline", "4h"],
  });

  // 2. Strategies
  const stratKeyLevel = await base44.entities.Strategy.create({
    name: "NQ Morning Key Level Reclaim",
    description: `Sweeps & reclaims around Daily Open, Prev Day H/L, and Asia/London/NY levels during the 08:15-11:50 ET morning session. ${DEMO_MARKER}`,
    instrument: "MNQ",
    strategy_type: "session_key_level",
    timeframe: "15m",
    entry_mode: "confirmed_reclaim",
    watched_levels: DEFAULT_WATCHED_LEVELS,
    session_start: "08:15",
    session_end: "11:50",
    use_vwap_filter: true,
    use_volume_filter: true,
    use_rsi_filter: false,
    fast_ema: 9,
    slow_ema: 21,
    atr_period: 14,
    atr_multiplier: 1.4,
    risk_percent: 1.5,
    reward_ratio: 2.2,
    fixed_contracts: 2,
    max_contracts: 3,
    breakeven_r: 1,
    trailing_stop: true,
    overnight_allowed: false,
    review_status: "approved",
    status: "active",
    knowledge_ids: [srcKeyLevels.id],
  });

  const stratOrb = await base44.entities.Strategy.create({
    name: "DTR Opening Range Breakout",
    description: `Captures 09:30-09:45 ET Opening Range breakouts on MES with VWAP + Volume confirmation. ${DEMO_MARKER}`,
    instrument: "MES",
    strategy_type: "orb_breakout",
    timeframe: "5m",
    entry_mode: "confirmed_reclaim",
    session_start: "09:30",
    session_end: "11:45",
    use_vwap_filter: true,
    use_volume_filter: true,
    use_rsi_filter: true,
    fast_ema: 9,
    slow_ema: 21,
    atr_period: 14,
    atr_multiplier: 1.5,
    risk_percent: 1.0,
    reward_ratio: 2.0,
    fixed_contracts: 1,
    max_contracts: 2,
    breakeven_r: 1,
    trailing_stop: false,
    overnight_allowed: false,
    review_status: "approved",
    status: "active",
    knowledge_ids: [srcOrb.id],
  });

  const stratGold = await base44.entities.Strategy.create({
    name: "Gold Session Liquidity Bounce",
    description: `Monitors London Low & Prev 4H High/Low reactions on Micro Gold (MGC) — paused in draft for backtest review. ${DEMO_MARKER}`,
    instrument: "MGC",
    strategy_type: "session_key_level",
    timeframe: "15m",
    entry_mode: "first_touch",
    watched_levels: ["daily_open", "prev_day_high", "prev_day_low", "london_low", "prev_4h_high"],
    session_start: "08:00",
    session_end: "11:30",
    use_vwap_filter: false,
    use_volume_filter: true,
    use_rsi_filter: true,
    fast_ema: 9,
    slow_ema: 21,
    atr_period: 14,
    atr_multiplier: 1.3,
    risk_percent: 1.0,
    reward_ratio: 2.5,
    fixed_contracts: 1,
    max_contracts: 2,
    breakeven_r: 0,
    trailing_stop: false,
    overnight_allowed: false,
    review_status: "draft",
    status: "paused",
    knowledge_ids: [srcKeyLevels.id, srcTrendline.id],
  });

  // 3. Realistic Closed Trades across recent business days (powers Desk, Calendar, Journal & Analytics Heatmap)
  const closedSpecs = [
    {
      daysAgo: 0,
      openH: 8,
      openM: 18,
      closeH: 10,
      closeM: 42,
      strat: stratKeyLevel,
      instrument: "MNQ",
      contract: "MNQZ6-SIM",
      side: "long",
      qty: 2,
      entry: 24210.5,
      stop: 24192.5,
      target: 24250.0,
      exit: 24248.0,
      pnl: 150.0,
      maePts: 8.5,
      maeUsd: 34.0,
      mfePts: 41.0,
      mfeUsd: 164.0,
      r: 2.08,
      tags: ["key-level", "morning-session", "reclaim"],
      note: "Clean reclaim of London High at 08:18 ET, trailed into pre-lunch high.",
    },
    {
      daysAgo: 1,
      openH: 8,
      openM: 25,
      closeH: 11,
      closeM: 15,
      strat: stratKeyLevel,
      instrument: "MNQ",
      contract: "MNQZ6-SIM",
      side: "long",
      qty: 2,
      entry: 24140.0,
      stop: 24120.0,
      target: 24184.0,
      exit: 24182.5,
      pnl: 170.0,
      maePts: 11.0,
      maeUsd: 44.0,
      mfePts: 45.0,
      mfeUsd: 180.0,
      r: 2.13,
      tags: ["key-level", "prev-day-low"],
      note: "Swept Prev Day Low then closed strong above with 1.8x volume.",
    },
    {
      daysAgo: 1,
      openH: 9,
      openM: 50,
      closeH: 10,
      closeM: 35,
      strat: stratOrb,
      instrument: "MES",
      contract: "MESZ6-SIM",
      side: "long",
      qty: 1,
      entry: 6854.0,
      stop: 6846.0,
      target: 6870.0,
      exit: 6869.5,
      pnl: 77.5,
      maePts: 3.5,
      maeUsd: 17.5,
      mfePts: 16.5,
      mfeUsd: 82.5,
      r: 1.94,
      tags: ["orb", "vwap-aligned"],
      note: "High-volume ORB breakout above 09:45 range high.",
    },
    {
      daysAgo: 2,
      openH: 13,
      openM: 20,
      closeH: 13,
      closeM: 55,
      strat: stratOrb,
      instrument: "MES",
      contract: "MESZ6-SIM",
      side: "short",
      qty: 1,
      entry: 6842.0,
      stop: 6852.0,
      target: 6822.0,
      exit: 6852.0,
      pnl: -50.0,
      maePts: 10.5,
      maeUsd: 52.5,
      mfePts: 2.0,
      mfeUsd: 10.0,
      r: -1.0,
      tags: ["afternoon-chop", "stop-out"],
      note: "Entered during afternoon chop — confirms morning window has cleaner edge.",
    },
    {
      daysAgo: 3,
      openH: 8,
      openM: 40,
      closeH: 10,
      closeM: 20,
      strat: stratKeyLevel,
      instrument: "MNQ",
      contract: "MNQZ6-SIM",
      side: "short",
      qty: 2,
      entry: 24310.0,
      stop: 24330.0,
      target: 24266.0,
      exit: 24272.0,
      pnl: 152.0,
      maePts: 9.0,
      maeUsd: 36.0,
      mfePts: 42.0,
      mfeUsd: 168.0,
      r: 1.9,
      tags: ["key-level", "asia-high"],
      note: "Asia High rejection before NY cash open.",
    },
    {
      daysAgo: 4,
      openH: 10,
      openM: 15,
      closeH: 11,
      closeM: 30,
      strat: stratGold,
      instrument: "MGC",
      contract: "MGCZ6-SIM",
      side: "long",
      qty: 1,
      entry: 3972.4,
      stop: 3966.4,
      target: 3987.4,
      exit: 3986.9,
      pnl: 145.0,
      maePts: 2.8,
      maeUsd: 28.0,
      mfePts: 15.2,
      mfeUsd: 152.0,
      r: 2.42,
      tags: ["gold", "london-low"],
      note: "Reclaimed London Low on MGC with minimal drawdown.",
    },
    {
      daysAgo: 5,
      openH: 9,
      openM: 45,
      closeH: 10,
      closeM: 10,
      strat: stratKeyLevel,
      instrument: "MNQ",
      contract: "MNQZ6-SIM",
      side: "long",
      qty: 2,
      entry: 24095.0,
      stop: 24075.0,
      target: 24139.0,
      exit: 24075.0,
      pnl: -80.0,
      maePts: 20.5,
      maeUsd: 82.0,
      mfePts: 6.0,
      mfeUsd: 24.0,
      r: -1.0,
      tags: ["stop-out", "early-entry"],
      note: "Entered too early before 09:45 cash open sweep finished.",
    },
    {
      daysAgo: 6,
      openH: 8,
      openM: 15,
      closeH: 11,
      closeM: 45,
      strat: stratKeyLevel,
      instrument: "MNQ",
      contract: "MNQZ6-SIM",
      side: "long",
      qty: 2,
      entry: 23980.0,
      stop: 23960.0,
      target: 24024.0,
      exit: 24034.0,
      pnl: 216.0,
      maePts: 12.0,
      maeUsd: 48.0,
      mfePts: 56.0,
      mfeUsd: 224.0,
      r: 2.7,
      tags: ["key-level", "daily-open", "morning-session"],
      note: "Daily Open bounce held until 11:45 ET lunchtime exit.",
    },
    {
      daysAgo: 7,
      openH: 10,
      openM: 5,
      closeH: 11,
      closeM: 10,
      strat: stratOrb,
      instrument: "MES",
      contract: "MESZ6-SIM",
      side: "short",
      qty: 1,
      entry: 6828.5,
      stop: 6837.5,
      target: 6810.5,
      exit: 6812.0,
      pnl: 82.5,
      maePts: 4.0,
      maeUsd: 20.0,
      mfePts: 18.0,
      mfeUsd: 90.0,
      r: 1.83,
      tags: ["orb", "trend-day"],
      note: "Bearish ORB continuation below VWAP.",
    },
    {
      daysAgo: 8,
      openH: 14,
      openM: 30,
      closeH: 15,
      closeM: 15,
      strat: stratKeyLevel,
      instrument: "MNQ",
      contract: "MNQZ6-SIM",
      side: "short",
      qty: 1,
      entry: 24185.0,
      stop: 24210.0,
      target: 24130.0,
      exit: 24210.0,
      pnl: -50.0,
      maePts: 25.0,
      maeUsd: 50.0,
      mfePts: 5.0,
      mfeUsd: 10.0,
      r: -1.0,
      tags: ["late-session", "stop-out"],
      note: "Late-day reversal hit full stop.",
    },
    {
      daysAgo: 9,
      openH: 8,
      openM: 32,
      closeH: 10,
      closeM: 55,
      strat: stratGold,
      instrument: "MGC",
      contract: "MGCZ6-SIM",
      side: "short",
      qty: 1,
      entry: 3996.0,
      stop: 4002.0,
      target: 3981.0,
      exit: 3985.5,
      pnl: 105.0,
      maePts: 2.1,
      maeUsd: 21.0,
      mfePts: 11.4,
      mfeUsd: 114.0,
      r: 1.75,
      tags: ["gold", "prev-4h-high"],
      note: "Clean rejection off Prev 4H High.",
    },
    {
      daysAgo: 10,
      openH: 9,
      openM: 38,
      closeH: 10,
      closeM: 48,
      strat: stratOrb,
      instrument: "MES",
      contract: "MESZ6-SIM",
      side: "long",
      qty: 1,
      entry: 6812.0,
      stop: 6804.0,
      target: 6828.0,
      exit: 6817.0,
      pnl: 25.0,
      maePts: 3.0,
      maeUsd: 15.0,
      mfePts: 10.5,
      mfeUsd: 52.5,
      r: 0.63,
      tags: ["orb", "trailing-stop"],
      note: "Booked partial gain via trailing stop before pullback.",
    },
  ];

  for (const item of closedSpecs) {
    await base44.entities.Trade.create({
      strategy_id: item.strat.id,
      strategy_name: item.strat.name,
      instrument: item.instrument,
      contract_name: item.contract,
      side: item.side,
      qty: item.qty,
      entry_price: item.entry,
      stop_price: item.stop,
      target_price: item.target,
      exit_price: item.exit,
      pnl: item.pnl,
      status: "closed",
      environment: "paper_sim",
      mae_points: item.maePts,
      mae_dollars: item.maeUsd,
      mfe_points: item.mfePts,
      mfe_dollars: item.mfeUsd,
      expected_mae: Number((item.maeUsd * 0.9).toFixed(2)),
      r_multiple: item.r,
      tags: [DEMO_TAG, ...item.tags],
      opened_at: recentTradingDayIso(item.daysAgo, item.openH, item.openM),
      closed_at: recentTradingDayIso(item.daysAgo, item.closeH, item.closeM),
      notes: `${item.note} ${DEMO_MARKER}`,
    });
  }

  // 1 active open Paper Simulator position so Desk Open Positions & Live Chart lines look rich
  await base44.entities.Trade.create({
    strategy_id: stratKeyLevel.id,
    strategy_name: stratKeyLevel.name,
    instrument: "MNQ",
    contract_name: "MNQZ6-SIM",
    side: "long",
    qty: 2,
    entry_price: 24228.5,
    stop_price: 24208.5,
    target_price: 24272.5,
    pnl: 54.0,
    status: "open",
    environment: "paper_sim",
    mae_points: 6.5,
    mae_dollars: 26.0,
    mfe_points: 16.0,
    mfe_dollars: 64.0,
    expected_mae: 36.0,
    tags: [DEMO_TAG, "key-level", "live-sim"],
    opened_at: recentTradingDayIso(0, 9, 35),
    notes: `Simulated long on confirmed Daily Open reclaim · est. MAE $36 ${DEMO_MARKER}`,
  });

  // 4. Realistic Signal Log entries (including TradingView webhook alert & guardrail skip)
  const signalSpecs = [
    {
      strategy_id: stratKeyLevel.id,
      strategy_name: stratKeyLevel.name,
      instrument: "MNQ",
      side: "long",
      price: 24228.5,
      reason: "Confirmed sweep & reclaim of Daily Open (24224.00) at 24228.50; 1.4x ATR(14) stop 20.00 pts.",
      status: "filled",
      note: `Simulated LONG 2 MNQZ6-SIM @ 24228.50 ${DEMO_MARKER}`,
      source: "paper sim · market feed",
    },
    {
      strategy_id: "tradingview_webhook",
      strategy_name: "SpacemanBTC TV Alert",
      instrument: "NQ",
      side: "long",
      price: 24231.25,
      reason: "TradingView alert: NQ1! swept Prev 4H Low and reclaimed with 1.9x volume.",
      status: "pending",
      note: `Received via TradingView webhook — review before live execution ${DEMO_MARKER}`,
      source: "tradingview webhook",
    },
    {
      strategy_id: stratOrb.id,
      strategy_name: stratOrb.name,
      instrument: "MES",
      side: "long",
      price: 6854.0,
      reason: "Bullish ORB breakout above 6852.75 (mid 6847.50); stop 8.00 pts.",
      status: "filled",
      note: `Simulated LONG 1 MESZ6-SIM @ 6854.00 ${DEMO_MARKER}`,
      source: "paper sim · market feed",
    },
    {
      strategy_id: stratKeyLevel.id,
      strategy_name: stratKeyLevel.name,
      instrument: "MNQ",
      side: "long",
      price: 24234.0,
      reason: "Repeated signal on London High while MNQ position already open.",
      status: "skipped",
      note: `Position already open on MNQ (duplicate guard active) ${DEMO_MARKER}`,
      source: "paper sim · market feed",
    },
    {
      strategy_id: stratGold.id,
      strategy_name: stratGold.name,
      instrument: "MGC",
      side: "short",
      price: 3996.0,
      reason: "First-touch resistance at Prev 4H High (3996.40); stop 6.00 pts.",
      status: "pending",
      note: `Strategy paused in draft — review backtest before enabling ${DEMO_MARKER}`,
      source: "paper sim · market feed",
    },
  ];

  for (const sig of signalSpecs) {
    await base44.entities.Signal.create(sig);
  }

  return {
    ok: true,
    created: {
      sources: 3,
      strategies: 3,
      trades: closedSpecs.length + 1,
      signals: signalSpecs.length,
    },
  };
}
