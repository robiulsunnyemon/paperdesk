import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, FlaskConical, Loader2, Play, Sparkles, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import EquityCurve from "@/components/lab/EquityCurve";
import StatTile from "@/components/lab/StatTile";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { clock, dayLabel, num, signed, usd } from "@/lib/format";
import { runBacktest } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

const TIMEFRAMES = [
  { value: "1m", label: "1m" },
  { value: "3m", label: "3m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1h" },
  { value: "4h", label: "4h" },
  { value: "1d", label: "1D" },
];

export default function BacktestDrawer({ strategy, open, onOpenChange, defaultBalance = 500 }) {
  const navigate = useNavigate();
  const [timeframe, setTimeframe] = useState("15m");
  const [balance, setBalance] = useState(String(defaultBalance));
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState(null);

  const executeBacktest = useServerFn(runBacktest);

  const run = useCallback(
    async (strat, tf, bal) => {
      if (!strat?.id) return;
      setRunning(true);
      try {
        const res = await executeBacktest({
          data: {
            strategyId: strat.id,
            timeframe: tf,
            startingBalance: Math.max(50, Number(bal) || 500),
            includeComparison: true,
          },
        });
        setReport(res);
      } catch (error) {
        toast.error(error?.message ?? "Backtest failed");
      } finally {
        setRunning(false);
      }
    },
    [executeBacktest],
  );

  useEffect(() => {
    if (!open || !strategy) return;
    const tf = strategy.timeframe || "15m";
    setTimeframe(tf);
    setBalance(String(defaultBalance || 500));
    setReport(null);
    run(strategy, tf, defaultBalance || 500);
  }, [open, strategy, defaultBalance, run]);

  const summary = report?.summary;
  const bestTiming = report?.comparison?.length
    ? [...report.comparison]
        .filter((row) => row.trades > 0)
        .sort((a, b) => a.worstMaeDollars - b.worstMaeDollars || b.netPnl - a.netPnl)[0]
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-primary" />
            Backtest &amp; Drawdown (MAE) Lab · {strategy?.name}
          </DialogTitle>
          <DialogDescription>
            Zero look-ahead replay with slippage, commissions, and entry-timing comparison to measure drawdown before enabling.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-secondary/30 p-3">
          <div>
            <Label className="text-[11px] text-muted-foreground">Timeframe</Label>
            <Select value={timeframe} onValueChange={setTimeframe}>
              <SelectTrigger className="mt-1 h-8 w-[96px] font-mono text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEFRAMES.map((tf) => (
                  <SelectItem key={tf.value} value={tf.value} className="font-mono text-[12px]">
                    {tf.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="bt_bal" className="text-[11px] text-muted-foreground">
              Simulated Balance ($)
            </Label>
            <Input
              id="bt_bal"
              type="number"
              className="mt-1 h-8 w-[130px] font-mono text-[12px] tnum"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
            />
          </div>
          <Button size="sm" className="h-8 gap-1.5" onClick={() => run(strategy, timeframe, balance)} disabled={running}>
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run replay
          </Button>
          {strategy ? (
            <Button
              size="sm"
              variant="secondary"
              className="h-8 gap-1.5"
              onClick={() => {
                onOpenChange(false);
                navigate({
                  to: "/coach",
                  search: {
                    prompt: `Run a timing & drawdown (MAE) backtest analysis for my strategy "${strategy.name}" (ID: ${strategy.id}) on ${timeframe}. Compare earlier vs later entry windows and suggest optimal contract sizing without exceeding my max_contracts cap.`,
                  },
                });
              }}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Ask AI Coach
            </Button>
          ) : null}
          {report ? (
            <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {report.candleCount} bars · {report.dataSource}
            </span>
          ) : null}
        </div>

        {running && !report ? (
          <div className="flex h-48 items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="font-mono text-[11px] uppercase tracking-[0.16em]">Running historical replay</span>
          </div>
        ) : summary ? (
          <div className="space-y-4">
            <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <StatTile
                label="Net P&L"
                value={signed(summary.netPnl)}
                tone={summary.netPnl > 0 ? "profit" : summary.netPnl < 0 ? "loss" : "neutral"}
                sub={`${summary.trades} trades`}
              />
              <StatTile label="Win Rate" value={`${summary.winRate.toFixed(1)}%`} sub={`${summary.wins}W / ${summary.losses}L`} />
              <StatTile label="Profit Factor" value={summary.profitFactor.toFixed(2)} sub={`Avg ${summary.avgR}R`} />
              <StatTile
                label="Max Drawdown"
                value={`${summary.maxDrawdownPct.toFixed(1)}%`}
                tone={summary.maxDrawdownPct > 15 ? "loss" : "neutral"}
                sub={usd(summary.maxDrawdownDollars)}
              />
              <StatTile
                label="Worst MAE"
                value={usd(summary.worstMaeDollars)}
                tone="loss"
                sub={`Avg ${usd(summary.avgMaeDollars)}`}
              />
              <StatTile label="Expectancy" value={signed(summary.expectancy)} sub="per trade" />
            </div>

            <section className="overflow-hidden rounded-xl border border-border bg-card/60">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Simulated Equity Curve</p>
                <p className="font-mono text-[11px] text-muted-foreground tnum">
                  {usd(summary.startingBalance)} → {usd(summary.finalEquity)}
                </p>
              </div>
              <div className="px-2 pb-2 pt-3">
                <EquityCurve data={report.curve} baseline={summary.startingBalance} maxDrawdownPct={summary.maxDrawdownPct} compact />
              </div>
            </section>

            {report.comparison?.length ? (
              <section className="overflow-hidden rounded-xl border border-border bg-card/60">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    Entry Timing &amp; Sizing Comparison (Drawdown Focus)
                  </p>
                  {bestTiming ? (
                    <span className="flex items-center gap-1 rounded-full border border-profit/30 bg-profit/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-profit">
                      <TrendingDown className="h-3 w-3" />
                      Lowest MAE: {bestTiming.label}
                    </span>
                  ) : null}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px] tnum">
                    <thead className="border-b border-border text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Scenario</th>
                        <th className="px-3 py-2 text-right">Trades</th>
                        <th className="px-3 py-2 text-right">Win %</th>
                        <th className="px-3 py-2 text-right">Worst MAE</th>
                        <th className="px-3 py-2 text-right">Avg MAE</th>
                        <th className="px-3 py-2 text-right">Max DD</th>
                        <th className="px-3 py-2 text-right">Net P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {report.comparison.map((row) => (
                        <tr
                          key={row.key}
                          className={cn(
                            row.key === "baseline" && "bg-secondary/30",
                            bestTiming && row.key === bestTiming.key && "bg-profit/5",
                          )}
                        >
                          <td className="px-3 py-2 font-sans text-[12px]">{row.label}</td>
                          <td className="px-3 py-2 text-right">{row.trades}</td>
                          <td className="px-3 py-2 text-right">{row.winRate.toFixed(1)}%</td>
                          <td className="px-3 py-2 text-right text-loss">{usd(row.worstMaeDollars)}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{usd(row.avgMaeDollars)}</td>
                          <td className="px-3 py-2 text-right">{row.maxDrawdownPct.toFixed(1)}%</td>
                          <td
                            className={cn(
                              "px-3 py-2 text-right",
                              row.netPnl > 0 ? "text-profit" : row.netPnl < 0 ? "text-loss" : "text-muted-foreground",
                            )}
                          >
                            {signed(row.netPnl)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            <section className="overflow-hidden rounded-xl border border-border bg-card/60">
              <div className="border-b border-border px-4 py-2.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  Simulated Trade Log ({report.trades.length})
                </p>
              </div>
              {report.trades.length ? (
                <div className="max-h-[260px] overflow-auto">
                  <table className="w-full text-left font-mono text-[11px] tnum">
                    <thead className="sticky top-0 border-b border-border bg-card text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Opened</th>
                        <th className="px-3 py-2">Side</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Entry</th>
                        <th className="px-3 py-2 text-right">Exit</th>
                        <th className="px-3 py-2 text-right">MAE ($)</th>
                        <th className="px-3 py-2 text-right">R</th>
                        <th className="px-3 py-2 text-right">P&amp;L</th>
                        <th className="px-3 py-2">Exit Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {[...report.trades].reverse().map((t, idx) => (
                        <tr key={`${t.openedAt}-${idx}`}>
                          <td className="px-3 py-2 text-muted-foreground">
                            {dayLabel(t.openedAt)} {clock(t.openedAt)}
                          </td>
                          <td className={cn("px-3 py-2 uppercase", t.side === "long" ? "text-profit" : "text-loss")}>
                            {t.side}
                          </td>
                          <td className="px-3 py-2 text-right">{t.qty}</td>
                          <td className="px-3 py-2 text-right">{num(t.entryPrice)}</td>
                          <td className="px-3 py-2 text-right">{num(t.exitPrice)}</td>
                          <td className="px-3 py-2 text-right text-loss">-{usd(t.maeDollars)}</td>
                          <td className="px-3 py-2 text-right">{t.rMultiple > 0 ? `+${t.rMultiple}` : t.rMultiple}R</td>
                          <td className={cn("px-3 py-2 text-right", t.pnl >= 0 ? "text-profit" : "text-loss")}>
                            {signed(t.pnl)}
                          </td>
                          <td className="px-3 py-2 font-sans text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              {t.ambiguousCollision ? <AlertTriangle className="h-3 w-3 text-amber-400" /> : null}
                              {t.exitReason}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
                  No setups triggered in this historical window. Try a wider session window, `15m` timeframe, or `First Touch` entry mode.
                </p>
              )}
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
