import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import {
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
  redactSettings,
} from "@/lib/crypto.server";
import { INSTRUMENTS, todayKey } from "@/lib/risk";
import { authenticate, clearTokenCache, listAccounts, missingCredentials } from "@/lib/tradovate.server";

export const getDeskState = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const rawSettings = await loadSettings(base44);
    const [strategies, signals, trades] = await Promise.all([
      base44.entities.Strategy.list("-created_date", 50),
      base44.entities.Signal.list("-created_date", 25),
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

    const stats = summarizeTrades(trades, rawSettings);
    return {
      settings: redactSettings(rawSettings),
      security: { encryptionConfigured: Boolean(getEncryptionKey()) },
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
      environment: z.enum(["demo", "live"]).optional(),
      account_id: z.string().max(120).nullable().optional(),
      account_name: z.string().max(120).nullable().optional(),
      starting_balance: z.number().min(0).max(100_000_000).optional(),
      daily_loss_limit: z.number().min(0).max(10_000_000).optional(),
      max_trades_per_day: z.number().int().min(0).max(100).optional(),
      flatten_at: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Flatten time must be HH:MM (24h)")
        .optional(),
      bot_status: z.enum(["running", "stopped"]).optional(),
      auto_execute: z.boolean().optional(),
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

export const syncBroker = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const settings = await loadSettings(base44);
    const { ok, positions, balance, closed } = await reconcileBrokerForAccount(base44, settings);
    return { ok, positions, balance, closed };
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
      }. Extract only concrete, mechanical guidance: entry conditions, exit and stop placement, position sizing and risk limits, session timing, and what invalidates a setup. Ignore anecdotes and motivational content. Write "rules" as a short numbered list an engineer could implement, and "summary" as two sentences on the method's edge and its main weakness.`,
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

Map that method onto the controls below, staying as close to the written rules as they allow. Instruments allowed: ${INSTRUMENTS.join(
        ", ",
      )}. If the source names a market use it, otherwise pick the one their style suits (index scalping → MES, momentum → MNQ, metals → MGC). fast_ema must be lower than slow_ema. atr_multiplier is the stop distance in ATRs. risk_percent is risk per trade and must stay between 0.25 and 2. reward_ratio is the target as a multiple of the stop, between 1 and 4. Where the rules say nothing, use the conservative default: 9/21 EMAs, ATR 14, 1.5x, 0.5% risk, 2R target. Write "description" as one sentence on the setup it waits for, and "reasoning" as one sentence naming which stated rule drove the main choices.`,
      response_json_schema: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          reasoning: { type: "string" },
          instrument: { type: "string" },
          fast_ema: { type: "number" },
          slow_ema: { type: "number" },
          atr_period: { type: "number" },
          atr_multiplier: { type: "number" },
          risk_percent: { type: "number" },
          reward_ratio: { type: "number" },
        },
        required: ["name", "instrument", "fast_ema", "slow_ema", "atr_multiplier", "risk_percent", "reward_ratio"],
      },
    });

    const clamp = (value, min, max, fallback) => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return fallback;
      return Math.min(max, Math.max(min, parsed));
    };

    const fast = Math.round(clamp(plan.fast_ema, 2, 50, 9));
    const slow = Math.max(fast + 1, Math.round(clamp(plan.slow_ema, 3, 200, 21)));

    const strategy = await base44.entities.Strategy.create({
      name: plan.name?.trim() || `${source.title} method`,
      description: plan.description ?? "",
      instrument: INSTRUMENTS.includes(plan.instrument) ? plan.instrument : "MES",
      fast_ema: fast,
      slow_ema: slow,
      atr_period: Math.round(clamp(plan.atr_period, 5, 50, 14)),
      atr_multiplier: clamp(plan.atr_multiplier, 0.5, 4, 1.5),
      risk_percent: clamp(plan.risk_percent, 0.25, 2, 0.5),
      reward_ratio: clamp(plan.reward_ratio, 1, 4, 2),
      max_contracts: 3,
      knowledge_ids: [source.id],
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
    const startingBalance = Number(settings.starting_balance) || 0;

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
