import { useCallback, useEffect, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import BotPanel from "@/components/lab/BotPanel";
import EquityCurve from "@/components/lab/EquityCurve";
import PnlCalendar from "@/components/lab/PnlCalendar";
import RiskPanel from "@/components/lab/RiskPanel";
import StatTile from "@/components/lab/StatTile";
import { PositionRow, SignalRow } from "@/components/lab/FeedCards";
import { clock, signed, usd } from "@/lib/format";
import { closeTrade, getDeskState, runCycle, saveSettings, syncBroker } from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/")({
  head: () => ({ meta: [{ title: "Desk · Paperdesk Trading Lab" }] }),
  component: DeskPage,
});

function DeskPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const inFlightRef = useRef(false);

  const fetchDesk = useServerFn(getDeskState);
  const cycle = useServerFn(runCycle);
  const patchSettings = useServerFn(saveSettings);
  const flatten = useServerFn(closeTrade);
  const reconcile = useServerFn(syncBroker);

  const load = useCallback(async () => {
    const next = await fetchDesk();
    setData(next);
    return next;
  }, [fetchDesk]);

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [load]);

  const settings = data?.settings;
  const autoScan = settings?.bot_status === "running" && settings?.auto_execute;

  useEffect(() => {
    if (!autoScan) return undefined;
    const id = window.setInterval(() => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      cycle()
        .then(load)
        .catch(() => {})
        .finally(() => {
          inFlightRef.current = false;
        });
    }, 60000);
    return () => window.clearInterval(id);
  }, [autoScan, cycle, load]);

  const onSync = async () => {
    setSyncing(true);
    try {
      const result = await reconcile();
      await load();
      toast.success(
        result.closed
          ? `Broker synced · ${result.closed} trade${result.closed === 1 ? "" : "s"} reconciled`
          : "Broker synced · positions up to date"
      );
    } catch (error) {
      toast.error(error?.message ?? "Broker sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const toggleBot = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const next = settings.bot_status === "running" ? "stopped" : "running";
      await patchSettings({ data: { id: settings.id, bot_status: next } });
      await load();
      toast(next === "running" ? "Bot armed" : "Bot stopped");
    } catch (error) {
      toast.error(error?.message ?? "Could not update the bot");
    } finally {
      setBusy(false);
    }
  };

  const scan = async () => {
    setBusy(true);
    try {
      const result = await cycle();
      await load();
      const placed = result.results.filter((r) => r.action === "order placed").length;
      const blocked = result.results.filter((r) => r.action === "blocked" || r.action === "rejected").length;
      if (!result.results.length) toast("No active strategies to scan");
      else toast(`${result.results.length} scanned · ${placed} orders · ${blocked} blocked`);
    } catch (error) {
      toast.error(error?.message ?? "Scan failed");
    } finally {
      setBusy(false);
    }
  };

  const onFlatten = async (tradeId) => {
    setBusy(true);
    try {
      const result = await flatten({ data: { tradeId } });
      await load();
      toast(`Position flattened${result?.pnl != null ? ` · ${signed(result.pnl)}` : ""}`);
    } catch (error) {
      toast.error(error?.message ?? "Could not flatten the position");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="font-mono text-[11px] uppercase tracking-[0.18em]">Loading the desk</span>
      </div>
    );
  }

  if (!data) {
    return <p className="text-sm text-muted-foreground">The desk could not load. Refresh the page to try again.</p>;
  }

  const { connection, broker, stats, strategies, signals, openTrades, curve } = data;
  const equity = broker.balance ?? stats.equity ?? (Number(settings.starting_balance) || 0);
  const connected = connection.connected;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            {settings.last_scan_at ? `Last scan ${clock(settings.last_scan_at)} ET` : "No scan yet"}
          </p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight sm:text-[40px]">The desk</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {settings.environment} account
          </span>
          <span
            className={
              connected
                ? "flex items-center gap-1.5 rounded-full border border-profit/40 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-profit"
                : "flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"
            }
          >
            <span className={connected ? "h-1.5 w-1.5 rounded-full bg-profit" : "h-1.5 w-1.5 rounded-full bg-muted-foreground"} />
            {connected ? "Tradovate linked" : "Not connected"}
          </span>
        </div>
      </header>

      {!connected ? (
        <Link
          to="/settings"
          className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card/60 px-4 py-3 transition-colors hover:border-muted-foreground/40"
        >
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.7} />
            <div>
              <p className="text-[13px]">
                {connection.missing?.length ? "Tradovate credentials missing" : "Tradovate is not connected"}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {connection.missing?.length
                  ? `Add your ${connection.missing.join(", ")} in settings to start routing orders.`
                  : connection.error || "Check your API access in settings."}
              </p>
            </div>
          </div>
          <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-primary">
            Settings <ArrowUpRight className="h-3 w-3" />
          </span>
        </Link>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Equity" value={usd(equity)} sub={broker.accountName ?? `from ${usd(settings.starting_balance)} start`} />
        <StatTile
          label="Today"
          value={signed(stats.realizedToday)}
          tone={stats.realizedToday > 0 ? "profit" : stats.realizedToday < 0 ? "loss" : "neutral"}
          sub={`${stats.tradesToday} trade${stats.tradesToday === 1 ? "" : "s"} opened`}
        />
        <StatTile label="Open risk" value={usd(stats.openRisk)} sub={`${openTrades.length} position${openTrades.length === 1 ? "" : "s"}`} />
        <StatTile label="Win rate" value={`${stats.winRate.toFixed(1)}%`} sub={`${stats.closedCount} closed trades`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <section className="overflow-hidden rounded-xl border border-border bg-card/60">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Equity curve</p>
              <p className="font-mono text-[11px] text-muted-foreground tnum">baseline {usd(settings.starting_balance)}</p>
            </div>
            <div className="overflow-hidden px-2 pb-2 pt-3">
              <EquityCurve data={curve} baseline={Number(settings.starting_balance) || 0} />
            </div>
          </section>

          <PnlCalendar />

          <section className="rounded-xl border border-border bg-card/60">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Open positions</p>
              <span className="font-mono text-[10px] text-muted-foreground tnum">{openTrades.length}</span>
            </div>
            {openTrades.length ? (
              <div className="divide-y divide-border">
                {openTrades.map((trade) => (
                  <PositionRow key={trade.id} position={trade} onClose={onFlatten} busy={busy} />
                ))}
              </div>
            ) : (
              <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
                {connected && broker.positions.length
                  ? `${broker.positions.length} position(s) at the broker are not tracked by the bot.`
                  : "Flat. The bot opens a position when a strategy fires."}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card/60">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Signal log</p>
              <Link to="/journal" className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground">
                Journal
              </Link>
            </div>
            {signals.length ? (
              <div className="divide-y divide-border">
                {signals.map((signal) => (
                  <SignalRow
                    key={signal.id}
                    signal={{
                      ...signal,
                      time: clock(signal.created_date),
                      strategy: signal.strategy_name,
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
                No signals yet. Run a scan to check your active strategies.
              </p>
            )}
          </section>
        </div>

        <div className="space-y-3">
          <BotPanel
            running={settings.bot_status === "running"}
            scanning={busy}
            syncing={syncing}
            onToggle={toggleBot}
            onScan={scan}
            onSync={connected ? onSync : undefined}
            mode={settings.environment}
            autoExecute={settings.auto_execute}
            tradesToday={stats.tradesToday}
            maxTrades={settings.max_trades_per_day}
          />
          <RiskPanel
            dailyPnl={stats.realizedToday}
            lossLimit={Number(settings.daily_loss_limit) || 0}
            tradesToday={stats.tradesToday}
            maxTrades={settings.max_trades_per_day}
            flattenAt={`${settings.flatten_at} ET`}
          />
          <section className="rounded-xl border border-border bg-card/60">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Strategies</p>
              <Link to="/strategies" className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground">
                Manage
              </Link>
            </div>
            {strategies.length ? (
              <div className="divide-y divide-border">
                {strategies.map((strategy) => (
                  <div key={strategy.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px]">{strategy.name}</p>
                      <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                        {strategy.instrument} · EMA {strategy.fast_ema}/{strategy.slow_ema} · ATR {strategy.atr_multiplier}x
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                      {strategy.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
                No strategies yet.{" "}
                <Link to="/strategies" className="text-primary underline-offset-4 hover:underline">
                  Build one
                </Link>
                .
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}