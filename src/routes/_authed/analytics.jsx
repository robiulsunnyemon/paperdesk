import { useCallback, useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import EquityCurve from "@/components/lab/EquityCurve";
import StatTile from "@/components/lab/StatTile";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { signed, usd } from "@/lib/format";
import { getAnalyticsData } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/analytics")({
  head: () => ({ meta: [{ title: "Analytics · Paperdesk Trading Lab" }] }),
  component: AnalyticsPage,
});

function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const val = payload[0]?.value;
  return (
    <div className="rounded-md border border-border bg-popover px-2.5 py-1.5 font-mono text-[11px] text-popover-foreground shadow-lg tnum">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p>{typeof val === "number" ? (payload[0].dataKey === "netPnl" ? signed(val) : `${val} trades`) : val}</p>
    </div>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-12 w-56" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-56 rounded-xl" />
      <div className="grid gap-3 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}

function AnalyticsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const fetchAnalytics = useServerFn(getAnalyticsData);

  const load = useCallback(async () => {
    const res = await fetchAnalytics();
    setData(res);
  }, [fetchAnalytics]);

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [load]);

  if (loading) return <AnalyticsSkeleton />;

  if (!data) {
    return <p className="text-sm text-muted-foreground">Could not load analytics. Refresh to try again.</p>;
  }

  const { analytics, curve, startingBalance, maxDrawdownPct, maxDrawdownDollars } = data;
  const { overall, byStrategy, byInstrument, timeOfDay, rDistribution } = analytics;

  const activeHours = timeOfDay.filter((h) => h.count > 0);
  const bestHour = activeHours.length
    ? [...activeHours].sort((a, b) => b.netPnl - a.netPnl || a.avgMae - b.avgMae)[0]
    : null;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Performance · Drawdown · Timing
          </p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">Analytics</h1>
        </div>
        <Button asChild size="sm" variant="secondary" className="gap-1.5">
          <Link to="/coach">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Analyze with AI Coach
          </Link>
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Net P&L"
          value={signed(overall.netPnl)}
          tone={overall.netPnl > 0 ? "profit" : overall.netPnl < 0 ? "loss" : "neutral"}
          sub={`${overall.count} closed trades · exp ${signed(overall.expectancy)}`}
        />
        <StatTile
          label="Win rate · PF"
          value={`${overall.winRate.toFixed(1)}%`}
          sub={`PF ${overall.profitFactor.toFixed(2)} · avg ${overall.avgR}R`}
        />
        <StatTile
          label="Worst MAE"
          value={usd(overall.worstMae)}
          tone={overall.worstMae > 0 ? "loss" : "neutral"}
          sub={`Avg drawdown / trade ${usd(overall.avgMae)}`}
        />
        <StatTile
          label="Max Drawdown"
          value={`${(maxDrawdownPct ?? 0).toFixed(1)}%`}
          tone={maxDrawdownPct > 15 ? "loss" : "neutral"}
          sub={usd(maxDrawdownDollars ?? 0)}
        />
      </div>

      {/* Time-of-Day Performance & Drawdown Heatmap */}
      <section className="rounded-xl border border-border bg-card/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Time-of-Day Performance &amp; MAE Heatmap (ET)
          </p>
          {bestHour ? (
            <span className="rounded-full border border-profit/30 bg-profit/10 px-2.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-profit">
              Strongest hour: {bestHour.label} ({signed(bestHour.netPnl)})
            </span>
          ) : (
            <span className="font-mono text-[10px] text-muted-foreground">No closed trades yet</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-5 lg:grid-cols-10">
          {timeOfDay.map((slot) => {
            const tone =
              slot.count === 0
                ? "border-border/50 bg-secondary/20 text-muted-foreground"
                : slot.netPnl > 0
                  ? "border-profit/30 bg-profit/10 text-profit"
                  : slot.netPnl < 0
                    ? "border-loss/30 bg-loss/10 text-loss"
                    : "border-border bg-secondary/40 text-foreground";
            return (
              <div key={slot.hour} className={cn("rounded-lg border p-2.5 font-mono tnum", tone)}>
                <p className="text-[10px] opacity-80">{slot.label}</p>
                <p className="mt-1.5 text-[12px] font-medium">{slot.count ? signed(slot.netPnl, 0) : "—"}</p>
                <p className="mt-1 text-[9px] text-muted-foreground">
                  {slot.count ? `${slot.count}t · ${slot.winRate.toFixed(0)}%` : "0 trades"}
                </p>
                {slot.avgMae > 0 ? <p className="mt-0.5 text-[9px] text-loss">MAE -{usd(slot.avgMae, 0)}</p> : null}
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        {/* Instrument Breakdown */}
        <section className="overflow-hidden rounded-xl border border-border bg-card/60">
          <div className="border-b border-border px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Instrument Breakdown</p>
          </div>
          {byInstrument.length ? (
            <div className="space-y-3 p-4">
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={byInstrument} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <XAxis dataKey="instrument" tick={{ fill: "#9a958b", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: "#9a958b", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <ReferenceLine y={0} stroke="hsl(var(--border))" />
                    <Tooltip content={<ChartTip />} />
                    <Bar dataKey="netPnl" radius={[4, 4, 0, 0]}>
                      {byInstrument.map((entry) => (
                        <Cell
                          key={entry.instrument}
                          fill={entry.netPnl >= 0 ? "hsl(var(--profit))" : "hsl(var(--loss))"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="divide-y divide-border rounded-lg border border-border">
                {byInstrument.map((row) => (
                  <div key={row.instrument} className="flex items-center justify-between px-3 py-2 font-mono text-[11px] tnum">
                    <span>{row.instrument}</span>
                    <span className="text-muted-foreground">
                      {row.count} trades · {row.winRate.toFixed(0)}% W · MAE {usd(row.avgMae, 0)}
                    </span>
                    <span className={row.netPnl >= 0 ? "text-profit" : "text-loss"}>{signed(row.netPnl)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="px-4 py-12 text-center text-[12px] text-muted-foreground">
              Close trades in Paper Simulator or Tradovate to populate instrument analytics.
            </p>
          )}
        </section>

        {/* R-Multiple Distribution */}
        <section className="overflow-hidden rounded-xl border border-border bg-card/60">
          <div className="border-b border-border px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">R-Multiple Distribution</p>
          </div>
          {overall.count > 0 ? (
            <div className="p-4">
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rDistribution} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <XAxis dataKey="label" tick={{ fill: "#9a958b", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: "#9a958b", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTip />} />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {rDistribution.map((entry) => (
                        <Cell
                          key={entry.key}
                          fill={entry.positive ? "hsl(var(--profit))" : "hsl(var(--loss))"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Healthy systems keep losses clustered near -1R while allowing winners to extend to +2R and beyond.
              </p>
            </div>
          ) : (
            <p className="px-4 py-12 text-center text-[12px] text-muted-foreground">
              R-multiple distribution appears once closed trades have stop and exit prices logged.
            </p>
          )}
        </section>
      </div>

      {/* Strategy-by-Strategy Comparison */}
      <section className="overflow-hidden rounded-xl border border-border bg-card/60">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Strategy-by-Strategy Comparison
          </p>
          <Link
            to="/strategies"
            className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-primary hover:underline"
          >
            Run Backtest <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
        {byStrategy.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px] tnum">
              <thead className="border-b border-border text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Strategy</th>
                  <th className="px-3 py-2.5 text-right">Trades</th>
                  <th className="px-3 py-2.5 text-right">Win %</th>
                  <th className="px-3 py-2.5 text-right">PF</th>
                  <th className="px-3 py-2.5 text-right">Avg R</th>
                  <th className="px-3 py-2.5 text-right">Avg MAE</th>
                  <th className="px-3 py-2.5 text-right">Worst MAE</th>
                  <th className="px-3 py-2.5 text-right">Expectancy</th>
                  <th className="px-4 py-2.5 text-right">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {byStrategy.map((row) => (
                  <tr key={row.name}>
                    <td className="px-4 py-2.5 font-sans text-[12px]">{row.name}</td>
                    <td className="px-3 py-2.5 text-right">{row.count}</td>
                    <td className="px-3 py-2.5 text-right">{row.winRate.toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right">{row.profitFactor.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right">{row.avgR}R</td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">{usd(row.avgMae)}</td>
                    <td className="px-3 py-2.5 text-right text-loss">{usd(row.worstMae)}</td>
                    <td className="px-3 py-2.5 text-right">{signed(row.expectancy)}</td>
                    <td className={cn("px-4 py-2.5 text-right", row.netPnl >= 0 ? "text-profit" : "text-loss")}>
                      {signed(row.netPnl)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">
            No closed strategy trades yet. Use Backtest on the Strategies page or arm the Paper Simulator on the Desk.
          </p>
        )}
      </section>

      {/* Full Equity Curve */}
      <section className="overflow-hidden rounded-xl border border-border bg-card/60">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Cumulative Equity Curve</p>
          <span className="font-mono text-[11px] text-muted-foreground tnum">baseline {usd(startingBalance)}</span>
        </div>
        <div className="px-2 pb-2 pt-3">
          <EquityCurve data={curve} baseline={startingBalance} maxDrawdownPct={maxDrawdownPct} />
        </div>
      </section>
    </div>
  );
}
