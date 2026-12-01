import { cn } from "@/lib/utils";

const TONE = {
  neutral: "text-foreground",
  profit: "text-profit",
  loss: "text-loss",
  muted: "text-muted-foreground",
};

export default function StatTile({ label, value, sub, tone = "neutral" }) {
  return (
    <div className="rounded-xl border border-border bg-card/60 px-4 py-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className={cn("mt-2.5 font-mono text-[22px] leading-none tnum", TONE[tone] ?? TONE.neutral)}>{value}</p>
      {sub ? <p className="mt-2.5 truncate text-[11px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}