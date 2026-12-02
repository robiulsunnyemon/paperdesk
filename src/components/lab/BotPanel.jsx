import { useState } from "react";
import { ArrowDownUp, Loader2, OctagonAlert, Play, RefreshCw, Square } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MODE_LABELS = {
  paper_sim: "Paper Simulator",
  demo: "Tradovate Demo",
  live: "Tradovate Live",
};

export default function BotPanel({
  running,
  scanning,
  syncing = false,
  killing = false,
  onToggle,
  onScan,
  onSync,
  onKillSwitch,
  mode = "paper_sim",
  autoExecute = false,
  tradesToday = 0,
  maxTrades = 4,
  openPositionsCount = 0,
}) {
  const [confirmKill, setConfirmKill] = useState(false);

  const routingLabel = !autoExecute
    ? "Signal only"
    : mode === "paper_sim"
      ? "Simulated fills"
      : mode === "live"
        ? "OCO live orders"
        : "OCO demo orders";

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
          <span
            className={cn(
              "font-mono text-[11px] uppercase tracking-[0.08em]",
              mode === "live" ? "text-loss" : mode === "paper_sim" ? "text-primary" : "text-foreground",
            )}
          >
            {MODE_LABELS[mode] ?? mode}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Order routing</span>
          <span className={cn("font-mono text-[12px]", autoExecute ? "text-primary" : "text-muted-foreground")}>
            {routingLabel}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Trades today</span>
          <span className="font-mono text-[12px] tnum">
            {tradesToday} / {maxTrades}
          </span>
        </div>
        <div className="flex gap-2 pt-1">
          <Button
            size="sm"
            variant={running ? "outline" : "default"}
            className="flex-1 gap-1.5"
            onClick={onToggle}
            disabled={scanning || killing}
          >
            {running ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {running ? "Stop" : "Start"}
          </Button>
          <Button size="sm" variant="secondary" className="flex-1 gap-1.5" onClick={onScan} disabled={scanning || killing}>
            {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            Scan
          </Button>
        </div>
        {onSync ? (
          <Button
            size="sm"
            variant="ghost"
            className="w-full gap-1.5 text-muted-foreground"
            onClick={onSync}
            disabled={syncing || scanning || killing}
          >
            {syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowDownUp className="h-3 w-3" />}
            Sync broker fills
          </Button>
        ) : null}

        {onKillSwitch ? (
          <div className="border-t border-border pt-3">
            <Button
              size="sm"
              variant="outline"
              className="w-full gap-1.5 border-loss/40 text-loss hover:bg-loss/10 hover:text-loss"
              onClick={() => setConfirmKill(true)}
              disabled={killing || scanning}
            >
              {killing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <OctagonAlert className="h-3.5 w-3.5" />}
              Flatten All &amp; Stop Bot
            </Button>
          </div>
        ) : null}
      </div>

      <AlertDialog open={confirmKill} onOpenChange={setConfirmKill}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Trigger Emergency Kill Switch?</AlertDialogTitle>
            <AlertDialogDescription>
              This will immediately halt the bot, disable auto-execution, cancel any working broker orders, and flatten{" "}
              {openPositionsCount ? `all ${openPositionsCount} open position(s)` : "all open positions"}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-loss text-white hover:bg-loss/90"
              onClick={() => {
                setConfirmKill(false);
                onKillSwitch?.();
              }}
            >
              Confirm Flatten &amp; Stop
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
