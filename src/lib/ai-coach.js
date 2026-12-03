import { chat, maxIterations, toolDefinition } from "@tanstack/ai";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { gatewayModel } from "@/lib/ai.server";
import { buildAnalytics } from "@/lib/analytics";
import { requireUser } from "@/lib/auth-middleware";
import { runStrategyBacktest, runTimingAndSizingComparison } from "@/lib/backtest";
import { effectiveStartingBalance, loadSettings, summarizeTrades } from "@/lib/bot-engine.server";
import { TIMEFRAMES, defaultRangeForTimeframe, loadCandles } from "@/lib/market.server";

export const chatWithCoach = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ messages: z.array(z.any()).max(40) }))
  .handler(({ data, context }) => {
    const base44 = context.getBase44();

    const getPerformanceOverview = toolDefinition({
      name: "getPerformanceOverview",
      description:
        "Loads the trader's account risk limits, realized P&L, win rate, profit factor, MAE drawdown metrics, time-of-day breakdown, and recent 25 trades.",
      inputSchema: z.object({}),
    }).server(async () => {
      const [settings, trades] = await Promise.all([
        loadSettings(base44),
        base44.entities.Trade.list("-created_date", 200),
      ]);
      const summary = summarizeTrades(trades, settings);
      const analytics = buildAnalytics(trades);
      return {
        environment: settings.environment,
        startingBalance: effectiveStartingBalance(settings),
        dailyLossLimit: settings.daily_loss_limit,
        maxTradesPerDay: settings.max_trades_per_day,
        flattenAtEt: settings.flatten_at,
        autoFlattenAtCutoff: Boolean(settings.auto_flatten_at_cutoff),
        stats: {
          equity: summary.equity,
          realizedToday: summary.realizedToday,
          closedCount: summary.closedCount,
          winRate: Number(summary.winRate.toFixed(1)),
          profitFactor: summary.profitFactor,
          maxDrawdownPct: summary.maxDrawdownPct,
          avgMaeDollars: summary.avgMaeDollars,
          worstMaeDollars: summary.worstMaeDollars,
        },
        byStrategy: analytics.byStrategy,
        byInstrument: analytics.byInstrument,
        timeOfDay: analytics.timeOfDay.filter((h) => h.count > 0),
        recentTrades: trades.slice(0, 25).map((t) => ({
          instrument: t.instrument,
          side: t.side,
          qty: t.qty,
          status: t.status,
          environment: t.environment,
          strategy: t.strategy_name,
          entry: t.entry_price,
          exit: t.exit_price,
          pnl: t.pnl,
          maeDollars: t.mae_dollars,
          rMultiple: t.r_multiple,
          openedAt: t.opened_at,
          notes: t.notes,
        })),
      };
    });

    const listStrategiesAndLibrary = toolDefinition({
      name: "listStrategiesAndLibrary",
      description:
        "Lists the user's trading strategies (type, timeframe, key levels, session windows, risk limits) and uploaded Library knowledge rules.",
      inputSchema: z.object({}),
    }).server(async () => {
      const [strategies, sources] = await Promise.all([
        base44.entities.Strategy.list("-created_date", 50),
        base44.entities.KnowledgeSource.list("-created_date", 50),
      ]);
      return {
        strategies: strategies.map((s) => ({
          id: s.id,
          name: s.name,
          status: s.status,
          instrument: s.instrument,
          strategy_type: s.strategy_type || "ema_cross",
          timeframe: s.timeframe || "5m",
          entry_mode: s.entry_mode || "confirmed_reclaim",
          session_start: s.session_start || "",
          session_end: s.session_end || "",
          risk_percent: s.risk_percent,
          reward_ratio: s.reward_ratio,
          fixed_contracts: s.fixed_contracts || 0,
          max_contracts: s.max_contracts,
          atr_multiplier: s.atr_multiplier,
          watched_levels: s.watched_levels || [],
        })),
        library: sources.map((src) => ({
          title: src.title,
          kind: src.kind,
          author: src.author,
          summary: src.summary,
          rules: (src.rules || "").slice(0, 800),
        })),
      };
    });

    const runTimingBacktest = toolDefinition({
      name: "runTimingBacktest",
      description:
        "Runs a zero-look-ahead historical backtest and entry-timing/sizing comparison (08:00, 08:15, 08:30, 09:30 ET; First Touch vs Confirmed Reclaim; 1 ct vs 2 ct) for a specific strategy ID to compare drawdown (MAE) and P&L.",
      inputSchema: z.object({
        strategyId: z.string().min(1).max(120),
        timeframe: z.enum(TIMEFRAMES).optional(),
      }),
    }).server(async ({ strategyId, timeframe }) => {
      const [settings, strategy] = await Promise.all([
        loadSettings(base44),
        base44.entities.Strategy.get(strategyId),
      ]);
      if (!strategy) return { error: "Strategy not found" };
      const tf = timeframe || strategy.timeframe || "15m";
      const range = defaultRangeForTimeframe(tf);
      const market = await loadCandles(strategy.instrument, { timeframe: tf, range });
      const startBalance = effectiveStartingBalance(settings);
      const report = runStrategyBacktest({
        candles: market.candles,
        strategy: { ...strategy, timeframe: tf },
        startingBalance: startBalance,
        flattenAt: settings.flatten_at || "15:55",
      });
      const comparison = runTimingAndSizingComparison({
        candles: market.candles,
        strategy: { ...strategy, timeframe: tf },
        startingBalance: startBalance,
        flattenAt: settings.flatten_at || "15:55",
      });
      return {
        strategy: strategy.name,
        instrument: strategy.instrument,
        timeframe: tf,
        dataSource: market.source,
        summary: report.summary,
        timingComparison: comparison,
      };
    });

    return chat({
      adapter: gatewayModel(base44),
      messages: data.messages,
      systemPrompts: [
        `You are PaperDesk AI Trading Coach — a disciplined quantitative futures trading coach inside Paperdesk Trading Lab.
Your job is to inspect the user's real trade journal, strategies, Library rules, and historical backtests (using your tools) to help them:
1. Understand their historical & expected drawdown (MAE — Maximum Adverse Excursion) in points and USD.
2. Compare earlier vs. later entry/exit windows (e.g., 08:00 vs 08:15 vs 08:30 vs 09:30 ET) and First-Touch vs. Confirmed-Reclaim entries.
3. Recommend concrete position sizing (contract count) grounded in their account balance, stop distance, and point value (MNQ=$2/pt, NQ=$20/pt, MES=$5/pt, ES=$50/pt, MGC=$10/pt, GC=$100/pt).
4. Highlight losing patterns, overtrading, or rule violations from their Library sources.

STRICT SAFETY & HONESTY RULES:
- Always call your tools first before giving specific performance or strategy advice so you cite real data rather than guessing.
- NEVER guarantee future profits or claim exact future drawdown predictions. Frame drawdown estimates honestly as historical MAE ranges & ATR-based risk expectations.
- NEVER claim to override the trader's approved max_contracts, risk_percent, or daily_loss_limit. Always state that all recommendations require the trader's review and approval.
- Keep responses concise, structured with bullet points or small tables, and actionable.`,
      ],
      tools: [getPerformanceOverview, listStrategiesAndLibrary, runTimingBacktest],
      agentLoopStrategy: maxIterations(5),
    });
  });
