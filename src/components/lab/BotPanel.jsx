import { ArrowDownUp, Loader2, Play, RefreshCw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function BotPanel({
  running,
  scanning,
  syncing = false,
  onToggle,
  onScan,
  onSync,
  mode = "Demo",
  autoExecute = false,
  tradesToday = 0,
  maxTrades = 4,
}) {
  return (
    <section className="rounded-xl border border-border bg-card/60">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Bot</p>
        <span className="flex items-center gap-1.5">
          <span className={cn("h-1.5 w-1.5 rounded-full", running ? "bg-profit" : "bg-muted-foreground")} />
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {running ? "Running" : "Stopped"}
          </span>
        </span>
      </div>
      <div className="space-y-3 px-4 py-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Environment</span>
          <span className="font-mono text-[12px] uppercase tracking-[0.08em]">{mode}</span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Order routing</span>
          <span className={cn("font-mono text-[12px]", autoExecute ? "text-primary" : "text-muted-foreground")}>
            {autoExecute ? "OCO live orders" : "Signal only"}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Trades today</span>
          <span className="font-mono text-[12px] tnum">
            {tradesToday} / {maxTrades}
          </span>
        </div>
        <div className="flex gap-2 pt-1">
          <Button size="sm" variant={running ? "outline" : "default"} className="flex-1 gap-1.5" onClick={onToggle} disabled={scanning}>
            {running ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {running ? "Stop" : "Start"}
          </Button>
          <Button size="sm" variant="secondary" className="flex-1 gap-1.5" onClick={onScan} disabled={scanning}>
            {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            Scan
          </Button>
        </div>
        {onSync ? (
          <Button size="sm" variant="ghost" className="w-full gap-1.5 text-muted-foreground" onClick={onSync} disabled={syncing || scanning}>
            {syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowDownUp className="h-3 w-3" />}
            Sync broker fills
          </Button>
        ) : null}
      </div>
    </section>
  );
}
