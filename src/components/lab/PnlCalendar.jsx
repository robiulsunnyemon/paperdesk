import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import BalanceSpark from "@/components/lab/BalanceSpark";
import DayTradesDialog from "@/components/lab/DayTradesDialog";
import { keyLabel, signed, usd } from "@/lib/format";
import { getTradeCalendar } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

const currentMonthKey = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);

const currentDayKey = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function monthCells(month) {
  const [year, index] = month.split("-").map(Number);
  const lead = new Date(Date.UTC(year, index - 1, 1)).getUTCDay();
  const total = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const cells = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= total; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  return cells;
}

function shiftMonth(month, delta) {
  const [year, index] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, index - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

const toneFor = (day) => {
  if (!day) return "empty";
  if (day.pnl > 0) return "profit";
  if (day.pnl < 0) return "loss";
  return "flat";
};

const CELL_TONES = {
  empty: "border-border/40 text-muted-foreground/50",
  profit: "border-profit/30 bg-profit/10 text-profit hover:bg-profit/20",
  loss: "border-loss/30 bg-loss/10 text-loss hover:bg-loss/20",
  flat: "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/70",
};

export default function PnlCalendar() {
  const [month, setMonth] = useState("");
  const [today, setToday] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const fetchCalendar = useServerFn(getTradeCalendar);

  useEffect(() => {
    setMonth(currentMonthKey());
    setToday(currentDayKey());
  }, []);

  useEffect(() => {
    if (!month) return undefined;
    let alive = true;
    setLoading(true);
    fetchCalendar({ data: { month } })
      .then((next) => {
        if (alive) setData(next);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [month, fetchCalendar]);

  const byDate = new Map((data?.days ?? []).map((day) => [day.date, day]));
  const cells = month ? monthCells(month) : [];
  const monthPnl = data?.monthPnl ?? 0;

  return (
    <section className="rounded-xl border border-border bg-card/60">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Calendar</p>
          {loading ? <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" /> : null}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setMonth(shiftMonth(month, -1))}
            className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[104px] text-center font-mono text-[11px] tracking-[0.06em]">
            {month ? keyLabel(`${month}-01`, { month: "long", year: "numeric" }) : ""}
          </span>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="px-3 pb-2 pt-3">
        <div className="grid grid-cols-7 gap-1 pb-1.5">
          {WEEKDAYS.map((label, index) => (
            <span
              key={`${label}-${index}`}
              className="text-center font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground"
            >
              {label}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((key, index) => {
            if (!key) return <span key={`blank-${index}`} />;
            const day = byDate.get(key);
            const tone = toneFor(day);
            return (
              <button
                key={key}
                type="button"
                disabled={!day}
                onClick={() => setSelected(day)}
                title={day ? `${keyLabel(key)} · ${signed(day.pnl)} · ${day.count} trade${day.count === 1 ? "" : "s"}` : keyLabel(key)}
                className={cn(
                  "flex h-11 flex-col items-start justify-between rounded-md border px-1.5 py-1 text-left transition-colors sm:h-12",
                  CELL_TONES[tone],
                  key === today && "ring-1 ring-primary/50",
                )}
              >
                <span className="font-mono text-[10px] tnum">{Number(key.slice(-2))}</span>
                {day ? <span className="font-mono text-[9px] tnum">{signed(day.pnl, 0)}</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-border px-4 py-2.5">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Month</p>
          <p
            className={cn(
              "font-mono text-[12px] tnum",
              monthPnl > 0 ? "text-profit" : monthPnl < 0 ? "text-loss" : "text-foreground",
            )}
          >
            {signed(monthPnl)}
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Balance</p>
          <p className="font-mono text-[11px] tnum">
            {usd(data?.openBalance ?? 0)} → {usd(data?.closeBalance ?? 0)}
          </p>
        </div>
        {data ? (
          <BalanceSpark openBalance={data.openBalance} closeBalance={data.closeBalance} days={data.days} />
        ) : null}
      </div>

      <DayTradesDialog day={selected} open={Boolean(selected)} onOpenChange={(next) => !next && setSelected(null)} />
    </section>
  );
}