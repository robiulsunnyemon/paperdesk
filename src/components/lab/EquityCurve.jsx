import { useMemo, useState } from "react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { dayLabel, signed, usd } from "@/lib/format";
import { cn } from "@/lib/utils";

const RANGES = [
  { key: "7d", label: "7D", days: 7 },
  { key: "30d", label: "30D", days: 30 },
  { key: "ytd", label: "YTD", days: null },
  { key: "all", label: "All", days: null },
];

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  const label = pt.t === "start" ? "Start" : pt.t === "now" ? "Now" : dayLabel(pt.t);
  return (
    <div className="space-y-0.5 rounded-md border border-border bg-popover px-2.5 py-1.5 font-mono text-[11px] text-popover-foreground shadow-lg tnum">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] text-muted-foreground">{label}</span>
        <span>{usd(pt.equity)}</span>
      </div>
      {pt.pnl != null ? (
        <div className={cn("text-[10px]", pt.pnl >= 0 ? "text-profit" : "text-loss")}>
          Trade: {signed(pt.pnl)} {pt.instrument ? `· ${pt.instrument}` : ""}
        </div>
      ) : null}
      {typeof pt.ddPct === "number" && pt.ddPct > 0 ? (
        <div className="text-[10px] text-loss">Drawdown: -{pt.ddPct.toFixed(1)}%</div>
      ) : null}
    </div>
  );
}

export default function EquityCurve({ data = [], baseline, maxDrawdownPct = null, compact = false }) {
  const [range, setRange] = useState("all");

  const filtered = useMemo(() => {
    if (!Array.isArray(data) || !data.length || range === "all") return data;
    const now = Date.now();
    const cutoff =
      range === "ytd"
        ? Date.UTC(new Date().getUTCFullYear(), 0, 1)
        : now - (RANGES.find((r) => r.key === range)?.days ?? 30) * 86_400_000;

    const kept = data.filter((pt) => {
      if (pt.t === "start" || pt.t === "now") return false;
      const ms = typeof pt.t === "number" ? pt.t : Date.parse(pt.t);
      return Number.isFinite(ms) && ms >= cutoff;
    });
    return kept.length >= 2 ? kept : data;
  }, [data, range]);

  return (
    <div>
      {!compact ? (
        <div className="mb-1.5 flex items-center justify-between px-2">
          <div className="flex gap-1">
            {RANGES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setRange(item.key)}
                className={cn(
                  "rounded px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] transition-colors",
                  range === item.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          {typeof maxDrawdownPct === "number" ? (
            <span className="font-mono text-[10px] text-muted-foreground tnum">
              Max DD <span className={maxDrawdownPct > 10 ? "text-loss" : "text-foreground"}>-{maxDrawdownPct.toFixed(1)}%</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <div className={compact ? "h-[165px] w-full" : "h-[210px] w-full"}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={filtered} margin={{ top: 6, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.26} />
                <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="t" hide />
            <YAxis domain={["dataMin - 25", "dataMax + 25"]} hide />
            <Tooltip content={<Tip />} cursor={{ stroke: "hsl(var(--border))" }} />
            {baseline ? <ReferenceLine y={baseline} stroke="hsl(var(--border))" strokeDasharray="3 4" /> : null}
            <Area
              type="monotone"
              dataKey="equity"
              stroke="hsl(var(--primary))"
              strokeWidth={1.6}
              fill="url(#equityFill)"
              dot={false}
              activeDot={{ r: 3, fill: "hsl(var(--primary))", stroke: "none" }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
