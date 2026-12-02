import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2, NotebookPen } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { SignalRow } from "@/components/lab/FeedCards";
import StatTile from "@/components/lab/StatTile";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { clock, dayLabel, num, signed, usd } from "@/lib/format";
import { updateTradeJournal } from "@/lib/server-fns";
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

function csvCell(val) {
  const s = String(val ?? "");
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function JournalPage() {
  const [trades, setTrades] = useState([]);
  const [signals, setSignals] = useState([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState("all");
  const [instrumentFilter, setInstrumentFilter] = useState("all");
  const [strategyFilter, setStrategyFilter] = useState("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [editing, setEditing] = useState(null);
  const [editNotes, setEditNotes] = useState("");
  const [editTags, setEditTags] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const saveJournal = useServerFn(updateTradeJournal);

  const load = useCallback(async () => {
    const [tradeList, signalList] = await Promise.all([
      base44.entities.Trade.list("-created_date", 300),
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

  const instruments = useMemo(
    () => [...new Set(trades.map((t) => t.instrument).filter(Boolean))].sort(),
    [trades],
  );
  const strategies = useMemo(
    () => [...new Set(trades.map((t) => t.strategy_name).filter(Boolean))].sort(),
    [trades],
  );

  const visible = useMemo(() => {
    return trades.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (instrumentFilter !== "all" && t.instrument !== instrumentFilter) return false;
      if (strategyFilter !== "all" && t.strategy_name !== strategyFilter) return false;
      if (modeFilter !== "all" && (t.environment || "demo") !== modeFilter) return false;
      const dt = (t.opened_at || t.created_date || "").slice(0, 10);
      if (dateFrom && dt && dt < dateFrom) return false;
      if (dateTo && dt && dt > dateTo) return false;
      return true;
    });
  }, [trades, statusFilter, instrumentFilter, strategyFilter, modeFilter, dateFrom, dateTo]);

  const closed = visible.filter((trade) => trade.status === "closed");
  const net = closed.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
  const wins = closed.filter((trade) => (Number(trade.pnl) || 0) > 0).length;
  const winRate = closed.length ? (wins / closed.length) * 100 : 0;
  const average = closed.length ? net / closed.length : 0;

  const openEditor = (trade) => {
    setEditing(trade);
    setEditNotes(trade.notes ?? "");
    setEditTags(Array.isArray(trade.tags) ? trade.tags.join(", ") : "");
  };

  const onSaveNote = async () => {
    if (!editing) return;
    setSavingNote(true);
    try {
      const tags = editTags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      await saveJournal({ data: { tradeId: editing.id, notes: editNotes, tags } });
      await load();
      setEditing(null);
      toast.success("Trade journal updated");
    } catch (error) {
      toast.error(error?.message ?? "Could not save trade notes");
    } finally {
      setSavingNote(false);
    }
  };

  const exportCsv = () => {
    if (!visible.length) {
      toast("No trades to export");
      return;
    }
    const headers = [
      "Opened",
      "Closed",
      "Environment",
      "Instrument",
      "Contract",
      "Strategy",
      "Side",
      "Qty",
      "Entry",
      "Stop",
      "Target",
      "Exit",
      "PnL",
      "MAE_USD",
      "R_Multiple",
      "Tags",
      "Notes",
    ];
    const rows = visible.map((t) => [
      t.opened_at ?? "",
      t.closed_at ?? "",
      t.environment ?? "demo",
      t.instrument ?? "",
      t.contract_name ?? "",
      t.strategy_name ?? "",
      t.side ?? "",
      t.qty ?? "",
      t.entry_price ?? "",
      t.stop_price ?? "",
      t.target_price ?? "",
      t.exit_price ?? "",
      t.pnl ?? "",
      t.mae_dollars ?? "",
      t.r_multiple ?? "",
      Array.isArray(t.tags) ? t.tags.join(";") : "",
      t.notes ?? "",
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `paperdesk-journal-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${visible.length} trade(s) to CSV`);
  };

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
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Every fill, MAE &amp; note</p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">Journal</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1">
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setStatusFilter(item.key)}
                className={cn(
                  "rounded-md px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors",
                  statusFilter === item.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="gap-1.5" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="grid gap-2 rounded-xl border border-border bg-card/60 p-3 sm:grid-cols-2 lg:grid-cols-5">
        <Select value={instrumentFilter} onValueChange={setInstrumentFilter}>
          <SelectTrigger className="h-8 font-mono text-[11px]">
            <SelectValue placeholder="Instrument" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All instruments</SelectItem>
            {instruments.map((sym) => (
              <SelectItem key={sym} value={sym} className="font-mono">
                {sym}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={strategyFilter} onValueChange={setStrategyFilter}>
          <SelectTrigger className="h-8 text-[11px]">
            <SelectValue placeholder="Strategy" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All strategies</SelectItem>
            {strategies.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={modeFilter} onValueChange={setModeFilter}>
          <SelectTrigger className="h-8 text-[11px]">
            <SelectValue placeholder="Mode" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All modes</SelectItem>
            <SelectItem value="paper_sim">Paper Simulator</SelectItem>
            <SelectItem value="demo">Tradovate Demo</SelectItem>
            <SelectItem value="live">Tradovate Live</SelectItem>
          </SelectContent>
        </Select>

        <Input
          type="date"
          className="h-8 font-mono text-[11px]"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="From date"
        />

        <Input
          type="date"
          className="h-8 font-mono text-[11px]"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="To date"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Filtered Net P&L" value={signed(net)} tone={net > 0 ? "profit" : net < 0 ? "loss" : "neutral"} sub={`${closed.length} closed`} />
        <StatTile label="Win rate" value={`${winRate.toFixed(1)}%`} sub={`${wins} of ${closed.length}`} />
        <StatTile label="Average trade" value={signed(average)} sub="per closed trade" />
        <StatTile label="Open" value={`${visible.filter((t) => t.status === "open").length}`} sub="active positions" />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card/60">
        <div className="hidden border-b border-border px-4 py-2.5 font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground md:grid md:grid-cols-[96px_1fr_56px_76px_76px_76px_54px_82px_32px]">
          <span>Opened</span>
          <span>Strategy &amp; Tags</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Entry</span>
          <span className="text-right">Exit</span>
          <span className="text-right">MAE</span>
          <span className="text-right">R</span>
          <span className="text-right">P&amp;L</span>
          <span />
        </div>
        {visible.length ? (
          <div className="divide-y divide-border">
            {visible.map((trade) => (
              <div
                key={trade.id}
                onClick={() => openEditor(trade)}
                className="grid cursor-pointer grid-cols-2 gap-y-1.5 px-4 py-3 transition-colors hover:bg-secondary/30 md:grid-cols-[96px_1fr_56px_76px_76px_76px_54px_82px_32px] md:items-center md:gap-y-0"
              >
                <span className="font-mono text-[10px] text-muted-foreground tnum">
                  {trade.opened_at ? `${dayLabel(trade.opened_at)} ${clock(trade.opened_at)}` : "—"}
                </span>
                <div className="col-span-1 min-w-0 pr-2">
                  <p className="truncate text-[12px]">
                    <span className="font-mono text-[11px]">{trade.instrument}</span>{" "}
                    <span className={cn("font-mono text-[10px] uppercase", trade.side === "long" ? "text-profit" : "text-loss")}>
                      {trade.side}
                    </span>{" "}
                    <span className="text-muted-foreground">{trade.strategy_name}</span>
                  </p>
                  {trade.tags?.filter((tag) => tag !== "__demo_seed__").length ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {trade.tags
                        .filter((tag) => tag !== "__demo_seed__")
                        .slice(0, 4)
                        .map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-border bg-secondary/60 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground"
                          >
                            #{tag}
                          </span>
                        ))}
                    </div>
                  ) : null}
                </div>
                <span className="text-right font-mono text-[11px] tnum">{trade.qty}</span>
                <span className="text-right font-mono text-[11px] tnum">{num(trade.entry_price)}</span>
                <span className="text-right font-mono text-[11px] tnum">
                  {trade.status === "closed" ? num(trade.exit_price) : "—"}
                </span>
                <span className="text-right font-mono text-[11px] text-loss tnum">
                  {trade.mae_dollars > 0 ? `-${usd(trade.mae_dollars, 0)}` : "—"}
                </span>
                <span className="text-right font-mono text-[11px] text-muted-foreground tnum">
                  {trade.r_multiple != null ? `${trade.r_multiple}R` : "—"}
                </span>
                <span
                  className={cn(
                    "text-right font-mono text-[11px] tnum",
                    trade.pnl == null ? "text-muted-foreground" : trade.pnl >= 0 ? "text-profit" : "text-loss",
                  )}
                >
                  {trade.pnl == null ? "open" : signed(trade.pnl)}
                </span>
                <span className="hidden justify-end text-muted-foreground md:flex">
                  <NotebookPen className="h-3.5 w-3.5" />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-10 text-center text-[12px] text-muted-foreground">
            No trades match your current filters.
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

      <Dialog open={Boolean(editing)} onOpenChange={(val) => !val && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Trade Notes · {editing?.instrument} {editing?.side?.toUpperCase()}
            </DialogTitle>
            <DialogDescription>
              Add setup tags and post-trade review notes. Your AI Coach can read these notes to spot patterns.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="trade_tags" className="text-[12px] text-muted-foreground">
                Tags (comma-separated)
              </Label>
              <Input
                id="trade_tags"
                className="mt-1.5 h-9 text-[13px]"
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="key-level, morning-session, reclaim, discipline"
              />
            </div>
            <div>
              <Label htmlFor="trade_notes" className="text-[12px] text-muted-foreground">
                Journal Notes
              </Label>
              <Textarea
                id="trade_notes"
                className="mt-1.5 min-h-[110px] text-[13px]"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="What did price do at the key level? Was entry early or well-timed?"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button size="sm" onClick={onSaveNote} disabled={savingNote}>
              {savingNote ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Save notes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
