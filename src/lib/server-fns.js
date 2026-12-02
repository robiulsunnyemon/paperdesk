import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { sendTradeAlert } from "@/lib/alerts.server";
import { buildAnalytics } from "@/lib/analytics";
import { requireUser } from "@/lib/auth-middleware";
import { runStrategyBacktest, runTimingAndSizingComparison } from "@/lib/backtest";
import { clearDemoDataForAccount, seedDemoDataForAccount } from "@/lib/demo-seed.server";
import {
  effectiveStartingBalance,
  emergencyKillSwitchForAccount,
  executeCycleForAccount,
  fetchBrokerSnapshot,
  flattenTradeForAccount,
  loadSettings,
  reconcileBrokerForAccount,
  summarizeTrades,
} from "@/lib/bot-engine.server";
import {
  decryptSettingsCredentials,
  encryptCredentialsPatch,
  getEncryptionKey,
  getMarketProviderStatus,
  getProviderSecret,
  redactSettings,
} from "@/lib/crypto.server";
import {
  DEFAULT_WATCHED_LEVELS,
  atrSeries,
  bollingerSeries,
  computeKeyLevels,
  ema,
  rsiSeries,
  volumeMaSeries,
  vwapSeries,
} from "@/lib/indicators";
import { TIMEFRAMES, loadCandles } from "@/lib/market.server";
import { INSTRUMENTS, todayKey } from "@/lib/risk";
import { authenticate, clearTokenCache, listAccounts, missingCredentials } from "@/lib/tradovate.server";

export const getDeskState = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const rawSettings = await loadSettings(base44);
    const [strategies, signals, trades] = await Promise.all([
      base44.entities.Strategy.list("-created_date", 50),
      base44.entities.Signal.list("-created_date", 30),
      base44.entities.Trade.list("-created_date", 300),
    ]);

    let connection = { connected: false, error: null, missing: [] };
    let broker = {
      accountId: null,
      accountName: null,
      accounts: [],
      positions: [],
      balance: null,
      environment: rawSettings.environment,
    };

    if (rawSettings.environment === "paper_sim") {
      connection = { connected: true, error: null, missing: [], paperSim: true };
    } else {
      try {
        const decrypted = await decryptSettingsCredentials(rawSettings);
        connection.missing = missingCredentials(decrypted);
        if (!connection.missing.length) {
          const snap = await fetchBrokerSnapshot(rawSettings);
          connection = { connected: true, error: null, missing: [] };
          broker = {
            accountId: snap.accountId,
            accountName: snap.accountName,
            accounts: snap.accounts.map((a) => ({ id: a.id, name: a.name })),
            positions: snap.positions,
            balance: snap.balance,
            environment: snap.env,
          };
        }
      } catch (error) {
        connection = { connected: false, error: error.message, missing: [] };
      }
    }

    const stats = summarizeTrades(trades, rawSettings);
    return {
      settings: redactSettings(rawSettings),
      security: { encryptionConfigured: Boolean(getEncryptionKey()) },
      marketProviders: getMarketProviderStatus(),
      connection,
      broker,
      strategies,
      signals,
      openTrades: stats.openTrades,
      closedTrades: trades.filter((t) => t.status === "closed").slice(0, 50),
      stats,
      curve: stats.curve ?? [],
    };
  });

export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      id: z.string().min(1).max(120),
      environment: z.enum(["paper_sim", "demo", "live"]).optional(),
      account_id: z.string().max(120).nullable().optional(),
      account_name: z.string().max(120).nullable().optional(),
      starting_balance: z.number().min(0).max(100_000_000).optional(),
      paper_balance: z.number().min(50).max(100_000_000).optional(),
      daily_loss_limit: z.number().min(0).max(10_000_000).optional(),
      max_trades_per_day: z.number().int().min(0).max(100).optional(),
      flatten_at: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Flatten time must be HH:MM (24h)")
        .optional(),
      auto_flatten_at_cutoff: z.boolean().optional(),
      bot_status: z.enum(["running", "stopped"]).optional(),
      auto_execute: z.boolean().optional(),
      alert_channel: z.enum(["none", "discord", "telegram"]).optional(),
      alert_webhook_url: z.string().max(500).optional(),
      market_data_provider: z.enum(["default", "massive", "databento", "tradovate_md"]).optional(),
      tv_username: z.string().max(120).optional(),
      tv_password: z.string().max(200).optional(),
      tv_cid: z.string().max(200).optional(),
      tv_sec: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const base44 = context.getBase44();
    const owned = await loadSettings(base44);
    if (String(owned.id) !== String(data.id)) {
      throw new Error("Account settings record does not belong to the signed-in user");
    }

    const { id, ...rawPatch } = data;
    const encryptedPatch = await encryptCredentialsPatch(rawPatch);
    const updated = await base44.entities.LabAccount.update(id, encryptedPatch);

    if ("tv_username" in encryptedPatch || "tv_password" in encryptedPatch || "tv_cid" in encryptedPatch || "tv_sec" in encryptedPatch) {
      clearTokenCache();
    }

    return redactSettings(updated);
  });

export const testConnection = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ environment: z.enum(["demo", "live"]) }))
  .handler(async ({ data, context }) => {
    const rawSettings = await loadSettings(context.getBase44());
    try {
      const decrypted = await decryptSettingsCredentials(rawSettings);
      const missing = missingCredentials(decrypted);
      if (missing.length) {
        return { ok: false, missing, error: `Missing credentials: ${missing.join(", ")}` };
      }
      const token = await authenticate(data.environment, decrypted, { forceRefresh: true });
      const accounts = await listAccounts(data.environment, token);
      return {
        ok: true,
        missing: [],
        error: null,
        environment: data.environment,
        accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
      };
    } catch (error) {
      return { ok: false, missing: [], error: error.message };
    }
  });

export const runCycle = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    return executeCycleForAccount(base44, settings, { requireRunning: false });
  });

export const closeTrade = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ tradeId: z.string().min(1).max(120) }))
  .handler(async ({ context, data }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    const trade = await base44.entities.Trade.get(data.tradeId);
    if (!trade) throw new Error("Trade not found");
    if (trade.status === "closed") return { ok: true, alreadyClosed: true };
    return flattenTradeForAccount(base44, settings, trade);
  });

export const emergencyKillSwitch = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    return emergencyKillSwitchForAccount(base44, settings);
  });

export const resetPaperAccount = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      paper_balance: z.number().min(50).max(100_000_000).default(500),
      clearPaperTrades: z.boolean().default(false),
    }),
  )
  .handler(async ({ context, data }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    await base44.entities.LabAccount.update(settings.id, {
      paper_balance: data.paper_balance,
    });
    let deleted = 0;
    if (data.clearPaperTrades) {
      const paperTrades = await base44.entities.Trade.filter({ environment: "paper_sim" });
      for (const trade of paperTrades) {
        await base44.entities.Trade.delete(trade.id).catch(() => null);
        deleted += 1;
      }
    }
    return { ok: true, paper_balance: data.paper_balance, deleted };
  });

export const syncBroker = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    const { ok, positions, balance, closed } = await reconcileBrokerForAccount(base44, settings);
    return { ok, positions, balance, closed };
  });

export const getMarketChartData = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(
    z.object({
      instrument: z.enum(INSTRUMENTS).default("NQ"),
      timeframe: z.enum(TIMEFRAMES).default("15m"),
      fastEma: z.number().int().min(2).max(100).default(9),
      slowEma: z.number().int().min(3).max(200).default(21),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    const provider = settings.market_data_provider || "default";
    const apiKey = getProviderSecret(provider);
    const [market, signals, openTrades] = await Promise.all([
      loadCandles(data.instrument, { timeframe: data.timeframe, provider, apiKey }),
      base44.entities.Signal.filter({ instrument: data.instrument }, { sort: "-created_date", limit: 30 }).then(
        (res) => res.items ?? res,
      ),
      base44.entities.Trade.filter({ instrument: data.instrument, status: "open" }).then((res) => res.items ?? res),
    ]);

    const candles = market.candles;
    const closes = candles.map((c) => c.close);
    const fast = ema(closes, data.fastEma);
    const slow = ema(closes, data.slowEma);
    const vwap = vwapSeries(candles);
    const rsi = rsiSeries(closes, 14);
    const bb = bollingerSeries(closes, 20, 2);
    const atrArr = atrSeries(candles, 14);
    const volMa = volumeMaSeries(candles, 20);
    const keyLevels = computeKeyLevels(candles);

    // Keep payload compact and fast for browser rendering (last 280 candles)
    const sliceStart = Math.max(0, candles.length - 280);
    const bars = candles.slice(sliceStart).map((c, idx) => {
      const i = sliceStart + idx;
      return {
        t: c.t,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume ?? 0,
        fastEma: Number((fast[i] ?? c.close).toFixed(2)),
        slowEma: Number((slow[i] ?? c.close).toFixed(2)),
        vwap: Number((vwap[i] ?? c.close).toFixed(2)),
        rsi: Number((rsi[i] ?? 50).toFixed(1)),
        bbUpper: Number((bb.upper[i] ?? c.close).toFixed(2)),
        bbMid: Number((bb.middle[i] ?? c.close).toFixed(2)),
        bbLower: Number((bb.lower[i] ?? c.close).toFixed(2)),
        atr: Number((atrArr[i] ?? 0).toFixed(2)),
        volMa: Math.round(volMa[i] ?? 0),
      };
    });

    return {
      instrument: data.instrument,
      timeframe: market.timeframe,
      source: market.source,
      stale: market.stale,
      feedError: market.feedError,
      bars,
      keyLevels,
      signals: signals.slice(0, 20).map((s) => ({
        id: s.id,
        side: s.side,
        price: s.price,
        status: s.status,
        strategy_name: s.strategy_name,
        created_date: s.created_date,
      })),
      openTrades: openTrades.map((t) => ({
        id: t.id,
        side: t.side,
        qty: t.qty,
        entry_price: t.entry_price,
        stop_price: t.stop_price,
        target_price: t.target_price,
        strategy_name: t.strategy_name,
      })),
    };
  });

export const runBacktest = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      strategyId: z.string().min(1).max(120),
      startingBalance: z.number().min(50).max(10_000_000).optional(),
      timeframe: z.enum(TIMEFRAMES).optional(),
      includeComparison: z.boolean().default(true),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    const [settings, strategy] = await Promise.all([
      loadSettings(base44),
      base44.entities.Strategy.get(data.strategyId),
    ]);
    if (!strategy) throw new Error("Strategy not found");

    const tf = data.timeframe || strategy.timeframe || "15m";
    const range = tf === "15m" || tf === "1h" ? "1mo" : tf === "4h" ? "3mo" : "5d";
    const market = await loadCandles(strategy.instrument, { timeframe: tf, range });
    const startBalance = data.startingBalance ?? effectiveStartingBalance(settings);

    const report = runStrategyBacktest({
      candles: market.candles,
      strategy: { ...strategy, timeframe: tf },
      startingBalance: startBalance,
      dailyLossLimit: Number(settings.daily_loss_limit) || 0,
      maxTradesPerDay: Number(settings.max_trades_per_day) || 6,
      flattenAt: settings.flatten_at || "15:55",
    });

    const comparison = data.includeComparison
      ? runTimingAndSizingComparison({
          candles: market.candles,
          strategy: { ...strategy, timeframe: tf },
          startingBalance: startBalance,
          flattenAt: settings.flatten_at || "15:55",
        })
      : [];

    return {
      strategy: {
        id: strategy.id,
        name: strategy.name,
        instrument: strategy.instrument,
        strategy_type: strategy.strategy_type || "ema_cross",
        timeframe: tf,
      },
      dataSource: market.source,
      candleCount: market.candles.length,
      summary: report.summary,
      curve: report.curve,
      trades: report.trades.slice(-100),
      comparison,
    };
  });

export const summarizeSource = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sourceId: z.string().min(1).max(120) }))
  .handler(async ({ context, data }) => {
    const base44 = context.getBase44();
    const source = await base44.entities.KnowledgeSource.get(data.sourceId);
    if (!source) throw new Error("Source not found");
    if (!source.file_uri) throw new Error("Upload a book or tutorial file first");

    const result = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are preparing trading rules for an automated futures bot from the attached material "${source.title}"${
        source.author ? ` by ${source.author}` : ""
      }. Extract only concrete, mechanical guidance: entry conditions, key levels or indicators, exit and stop placement, position sizing and risk limits, session timing, and what invalidates a setup. Ignore anecdotes and motivational content. Write "rules" as a short numbered list an engineer could implement, and "summary" as two sentences on the method's edge and its main weakness.`,
      file_urls: [source.file_uri],
      response_json_schema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          rules: { type: "string" },
        },
        required: ["summary", "rules"],
      },
    });

    await base44.entities.KnowledgeSource.update(source.id, {
      summary: result.summary ?? "",
      rules: result.rules ?? "",
    });
    return { ok: true, summary: result.summary ?? "", rules: result.rules ?? "" };
  });

export const strategyFromSource = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sourceId: z.string().min(1).max(120) }))
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    const source = await base44.entities.KnowledgeSource.get(data.sourceId);
    if (!source) throw new Error("Source not found");

    const material = [source.rules, source.summary].filter(Boolean).join("\n\n").trim().slice(0, 12000);
    if (!material) throw new Error("Add or extract this trader's rules first");

    const plan = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are configuring an automated futures bot to copy the method of "${source.title}"${
        source.author ? ` (${source.author})` : ""
      }.

Their written rules:
${material}

Map that method onto the controls below, staying as close to the written rules as they allow.
- strategy_type must be one of: "session_key_level" (for Asia/London/NY/Daily/4H/Prev Day key level bounces or rejections), "orb_breakout" (for Opening Range Breakout), or "ema_cross" (for moving average trend/crossover).
- timeframe must be one of: ${TIMEFRAMES.join(", ")}.
- entry_mode must be "first_touch" or "confirmed_reclaim".
- Instruments allowed: ${INSTRUMENTS.join(", ")}.
- risk_percent must stay between 0.25 and 2. reward_ratio between 1 and 4.
- Write "description" naming the setup AND explicitly citing the source provenance ("Source: ${source.title}").
- Write "reasoning" naming which stated rule drove the choices and flagging any assumptions.`,
      response_json_schema: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          reasoning: { type: "string" },
          strategy_type: { type: "string" },
          timeframe: { type: "string" },
          entry_mode: { type: "string" },
          session_start: { type: "string" },
          session_end: { type: "string" },
          instrument: { type: "string" },
          fast_ema: { type: "number" },
          slow_ema: { type: "number" },
          atr_period: { type: "number" },
          atr_multiplier: { type: "number" },
          risk_percent: { type: "number" },
          reward_ratio: { type: "number" },
        },
        required: ["name", "instrument", "strategy_type", "fast_ema", "slow_ema", "atr_multiplier", "risk_percent", "reward_ratio"],
      },
    });

    const clamp = (value, min, max, fallback) => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return fallback;
      return Math.min(max, Math.max(min, parsed));
    };

    const fast = Math.round(clamp(plan.fast_ema, 2, 50, 9));
    const slow = Math.max(fast + 1, Math.round(clamp(plan.slow_ema, 3, 200, 21)));
    const strategyType = ["ema_cross", "session_key_level", "orb_breakout"].includes(plan.strategy_type)
      ? plan.strategy_type
      : "ema_cross";
    const timeframe = TIMEFRAMES.includes(plan.timeframe) ? plan.timeframe : "15m";
    const entryMode = plan.entry_mode === "first_touch" ? "first_touch" : "confirmed_reclaim";

    const strategy = await base44.entities.Strategy.create({
      name: plan.name?.trim() || `${source.title} method`,
      description: `${plan.description ?? ""}${plan.reasoning ? ` · Assumptions: ${plan.reasoning}` : ""}`.trim(),
      instrument: INSTRUMENTS.includes(plan.instrument) ? plan.instrument : "MNQ",
      strategy_type: strategyType,
      timeframe,
      entry_mode: entryMode,
      watched_levels: strategyType === "session_key_level" ? DEFAULT_WATCHED_LEVELS : [],
      session_start: /^\d{2}:\d{2}$/.test(plan.session_start || "") ? plan.session_start : "08:15",
      session_end: /^\d{2}:\d{2}$/.test(plan.session_end || "") ? plan.session_end : "11:50",
      fast_ema: fast,
      slow_ema: slow,
      atr_period: Math.round(clamp(plan.atr_period, 5, 50, 14)),
      atr_multiplier: clamp(plan.atr_multiplier, 0.5, 4, 1.5),
      risk_percent: clamp(plan.risk_percent, 0.25, 2, 0.5),
      reward_ratio: clamp(plan.reward_ratio, 1, 4, 2),
      max_contracts: 1,
      overnight_allowed: false,
      knowledge_ids: [source.id],
      review_status: "draft",
      status: "paused",
    });

    return { strategy, reasoning: plan.reasoning ?? "" };
  });

export const getTradeCalendar = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    const page = await base44.entities.Trade.filter({ status: "closed" }, { sort: "closed_at", limit: 500 });
    const trades = page.items ?? page;
    const startingBalance = effectiveStartingBalance(settings);

    let running = startingBalance;
    const byDay = new Map();
    for (const trade of trades) {
      if (!trade.closed_at) continue;
      const key = todayKey(new Date(trade.closed_at));
      const entry = byDay.get(key) ?? { date: key, pnl: 0, count: 0, balance: 0, trades: [] };
      entry.pnl += Number(trade.pnl) || 0;
      entry.count += 1;
      entry.trades.push({
        id: trade.id,
        instrument: trade.instrument,
        contract_name: trade.contract_name,
        strategy_name: trade.strategy_name,
        side: trade.side,
        qty: trade.qty,
        entry_price: trade.entry_price,
        exit_price: trade.exit_price,
        pnl: Number(trade.pnl) || 0,
        mae_dollars: trade.mae_dollars ?? null,
        closed_at: trade.closed_at,
      });
      running += Number(trade.pnl) || 0;
      entry.balance = Number(running.toFixed(2));
      byDay.set(key, entry);
    }

    const all = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    const monthStart = `${data.month}-01`;
    const days = all.filter((day) => day.date.startsWith(data.month));
    const prior = all.filter((day) => day.date < monthStart);
    const openBalance = prior.length ? prior[prior.length - 1].balance : startingBalance;
    const closeBalance = days.length ? days[days.length - 1].balance : openBalance;
    const monthPnl = days.reduce((sum, day) => sum + day.pnl, 0);

    return {
      month: data.month,
      startingBalance,
      openBalance: Number(openBalance.toFixed(2)),
      closeBalance: Number(closeBalance.toFixed(2)),
      monthPnl: Number(monthPnl.toFixed(2)),
      days: days.map((day) => ({ ...day, pnl: Number(day.pnl.toFixed(2)) })),
    };
  });

export const getAnalyticsData = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const [settings, trades, strategies] = await Promise.all([
      loadSettings(base44),
      base44.entities.Trade.list("-created_date", 500),
      base44.entities.Strategy.list("-created_date", 100),
    ]);
    const stats = summarizeTrades(trades, settings);
    const analytics = buildAnalytics(trades);
    return {
      environment: settings.environment,
      startingBalance: stats.startingBalance,
      equity: stats.equity,
      maxDrawdownPct: stats.maxDrawdownPct,
      maxDrawdownDollars: stats.maxDrawdownDollars,
      curve: stats.curve,
      analytics,
      strategyCount: strategies.length,
    };
  });

export const updateTradeJournal = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      tradeId: z.string().min(1).max(120),
      notes: z.string().max(2000).optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const base44 = context.getBase44();
    const trade = await base44.entities.Trade.get(data.tradeId);
    if (!trade) throw new Error("Trade not found");
    const patch = {};
    if (data.notes !== undefined) patch.notes = data.notes;
    if (data.tags !== undefined) patch.tags = data.tags;
    const updated = await base44.entities.Trade.update(trade.id, patch);
    return { ok: true, trade: updated };
  });

export const testAlertWebhook = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      alert_channel: z.enum(["none", "discord", "telegram"]),
      alert_webhook_url: z.string().max(500).optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    let targetUrl = data.alert_webhook_url.trim();
    if (!targetUrl) {
      const settings = await loadSettings(context.getBase44());
      const decrypted = await decryptSettingsCredentials(settings);
      targetUrl = decrypted.alert_webhook_url || "";
    }
    return sendTradeAlert(
      { alert_channel: data.alert_channel, alert_webhook_url: targetUrl },
      {
        title: "Connection Test",
        body: "PaperDesk real-time alerts are active. You will be notified on fills, stops/targets, daily loss limits, TradingView alerts, and kill switch events.",
        tone: "profit",
      },
    );
  });

export const rotateTvWebhookToken = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(24));
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await base44.entities.LabAccount.update(settings.id, { tv_webhook_token: token });
    return { ok: true, tv_webhook_token: token };
  });

export const seedDemoData = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    return seedDemoDataForAccount(context.getBase44());
  });

export const clearDemoData = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    return clearDemoDataForAccount(context.getBase44());
  });

export const getQuickSearchIndex = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const [settings, strategies, trades, sources] = await Promise.all([
      loadSettings(base44),
      base44.entities.Strategy.list("-created_date", 30),
      base44.entities.Trade.list("-created_date", 20),
      base44.entities.KnowledgeSource.list("-created_date", 30),
    ]);
    return {
      flattenAt: settings.flatten_at || "15:55",
      botStatus: settings.bot_status || "stopped",
      environment: settings.environment || "paper_sim",
      strategies: strategies.map((s) => ({ id: s.id, name: s.name, instrument: s.instrument, status: s.status })),
      trades: trades.map((t) => ({
        id: t.id,
        instrument: t.instrument,
        side: t.side,
        status: t.status,
        pnl: t.pnl,
        strategy_name: t.strategy_name,
      })),
      sources: sources.map((src) => ({ id: src.id, title: src.title, kind: src.kind, author: src.author })),
    };
  });
