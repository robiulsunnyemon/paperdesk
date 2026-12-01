import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import StatTile from "@/components/lab/StatTile";
import { SignalRow } from "@/components/lab/FeedCards";
import { clock, dayLabel, num, signed, usd } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/journal")({
  head: () => ({ meta: [{ title: "Journal · Paperdesk Trading Lab" }] }),
  component: JournalPage,
});

const FILTERS = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "closed", label: "Closed" },
];

function JournalPage() {
  const [trades, setTrades] = useState([]);
  const [signals, setSignals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");

  const load = useCallback(async () => {
    const [tradeList, signalList] = await Promise.all([
      base44.entities.Trade.list("-created_date", 200),
      base44.entities.Signal.list("-created_date", 60),
    ]);
    setTrades(tradeList);
    setSignals(signalList);
  }, []);

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [load]);

  const closed = trades.filter((trade) => trade.status === "closed");
  const net = closed.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
  const wins = closed.filter((trade) => (Number(trade.pnl) || 0) > 0).length;
  const winRate = closed.length ? (wins / closed.length) * 100 : 0;
  const average = closed.length ? net / closed.length : 0;
  const visible = trades.filter((trade) => filter === "all" || trade.status === filter);

  if (loading) {
    return (
      <div className="flex h-[50vh] items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="font-mono text-[11px] uppercase tracking-[0.18em]">Loading journal</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Every fill, every skip</p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">Journal</h1>
        </div>
        <div className="flex gap-1">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={cn(
                "rounded-md px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors",
                filter === item.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Net P&L" value={signed(net)} tone={net > 0 ? "profit" : net < 0 ? "loss" : "neutral"} sub={`${closed.length} closed`} />
        <StatTile label="Win rate" value={`${winRate.toFixed(1)}%`} sub={`${wins} of ${closed.length}`} />
        <StatTile label="Average trade" value={signed(average)} sub="per closed trade" />
        <StatTile label="Open" value={`${trades.filter((t) => t.status === "open").length}`} sub="positions at the broker" />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card/60">
        <div className="hidden border-b border-border px-4 py-2.5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground sm:grid sm:grid-cols-[92px_1fr_90px_88px_88px_84px]">
          <span>Opened</span>
          <span>Strategy</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Entry</span>
          <span className="text-right">Exit</span>
          <span className="text-right">P&amp;L</span>
        </div>
        {visible.length ? (
          <div className="divide-y divide-border">
            {visible.map((trade) => (
              <div
                key={trade.id}
                className="grid grid-cols-2 gap-y-1.5 px-4 py-3 sm:grid-cols-[92px_1fr_90px_88px_88px_84px] sm:items-center sm:gap-y-0"
              >
                <span className="font-mono text-[10px] text-muted-foreground tnum">
                  {trade.opened_at ? `${dayLabel(trade.opened_at)} ${clock(trade.opened_at)}` : "—"}
                </span>
                <span className="col-span-1 min-w-0 truncate text-[12px] sm:order-none">
                  <span className="font-mono text-[11px]">{trade.instrument}</span>{" "}
                  <span className={cn("font-mono text-[10px] uppercase", trade.side === "long" ? "text-profit" : "text-loss")}>
                    {trade.side}
                  </span>{" "}
                  <span className="text-muted-foreground">{trade.strategy_name}</span>
                </span>
                <span className="text-right font-mono text-[11px] tnum">{trade.qty}</span>
                <span className="text-right font-mono text-[11px] tnum">{num(trade.entry_price)}</span>
                <span className="text-right font-mono text-[11px] tnum">
                  {trade.status === "closed" ? num(trade.exit_price) : "—"}
                </span>
                <span
                  className={cn(
                    "text-right font-mono text-[11px] tnum",
                    trade.pnl == null ? "text-muted-foreground" : trade.pnl >= 0 ? "text-profit" : "text-loss"
                  )}
                >
                  {trade.pnl == null ? "open" : signed(trade.pnl)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-10 text-center text-[12px] text-muted-foreground">
            No trades here yet. Run a scan from the desk.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card/60">
        <div className="border-b border-border px-4 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Signal history</p>
        </div>
        {signals.length ? (
          <div className="divide-y divide-border">
            {signals.map((signal) => (
              <SignalRow
                key={signal.id}
                signal={{ ...signal, time: clock(signal.created_date), strategy: signal.strategy_name }}
              />
            ))}
          </div>
        ) : (
          <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">No signals logged yet.</p>
        )}
      </section>
    </div>
  );
}