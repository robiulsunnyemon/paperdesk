import { usd } from "@/lib/format";

export default function RiskPanel({ dailyPnl = 0, lossLimit = 100, tradesToday = 0, maxTrades = 4, flattenAt = "15:55 ET" }) {
  const used = Math.max(0, -dailyPnl);
  const width = Math.min(100, (used / Math.max(lossLimit, 1)) * 100);
  const locked = used >= lossLimit;

  return (
    <section className="rounded-xl border border-border bg-card/60">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Guardrails</p>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {locked ? "Locked" : "Armed"}
        </span>
      </div>
      <div className="space-y-4 px-4 py-4">
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] text-muted-foreground">Daily loss budget</span>
            <span className="font-mono text-[12px] tnum">
              {usd(used, 0)} / {usd(lossLimit, 0)}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
            <div
              className={locked ? "h-full rounded-full bg-loss" : "h-full rounded-full bg-primary"}
              style={{ width: `${width}%` }}
            />
          </div>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Trades today</span>
          <span className="font-mono text-[12px] tnum">
            {tradesToday} / {maxTrades}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-muted-foreground">Flatten before</span>
          <span className="font-mono text-[12px]">{flattenAt}</span>
        </div>
      </div>
    </section>
  );
}