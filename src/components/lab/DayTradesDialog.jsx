import { clock, num, signed } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export default function DayTradesDialog({ day, open, onOpenChange }) {
  const trades = day?.trades ?? [];
  const pnl = Number(day?.pnl) || 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-[22px] leading-none tracking-tight">
            {day ? new Date(`${day.date}T12:00:00Z`).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              timeZone: "UTC",
            }) : ""}
          </DialogTitle>
          <DialogDescription>
            {trades.length} closed trade{trades.length === 1 ? "" : "s"} ·{" "}
            <span className={cn("font-mono tnum", pnl >= 0 ? "text-profit" : "text-loss")}>{signed(pnl)}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[52vh] divide-y divide-border overflow-y-auto">
          {trades.map((trade) => (
            <div key={trade.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[12px]">
                  <span className="font-mono text-[11px]">{trade.instrument}</span>{" "}
                  <span className={cn("font-mono text-[10px] uppercase", trade.side === "long" ? "text-profit" : "text-loss")}>
                    {trade.side}
                  </span>{" "}
                  <span className="font-mono text-[11px] text-muted-foreground tnum">
                    {trade.qty} @ {num(trade.entry_price)} → {num(trade.exit_price)}
                  </span>
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                  {clock(trade.closed_at)} ET · {trade.strategy_name ?? trade.instrument}
                </p>
              </div>
              <span className={cn("shrink-0 font-mono text-[12px] tnum", (trade.pnl ?? 0) >= 0 ? "text-profit" : "text-loss")}>
                {signed(trade.pnl)}
              </span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}