import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usd } from "@/lib/format";

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-2 py-1 font-mono text-[11px] text-popover-foreground shadow-lg tnum">
      {usd(payload[0].value)}
    </div>
  );
}

export default function EquityCurve({ data, baseline }) {
  return (
    <div className="h-[210px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 8 }}>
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
  );
}