import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { parseTimeMinutes } from "@/lib/risk";
import { cn } from "@/lib/utils";

const CLOCK_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function computeMarketStatus(now, flattenAt = "15:55") {
  const parts = CLOCK_FMT.formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = get("weekday");
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const second = Number(get("second"));
  const mins = hour * 60 + minute;

  let session = "Closed";
  let tone = "text-muted-foreground border-border";

  const isWeekendClosed =
    weekday === "Sat" || (weekday === "Fri" && mins >= 17 * 60) || (weekday === "Sun" && mins < 18 * 60);
  const isDailyMaint = mins >= 17 * 60 && mins < 18 * 60;

  if (!isWeekendClosed && !isDailyMaint) {
    if (weekday !== "Sun" && mins >= 9 * 60 + 30 && mins < 16 * 60) {
      session = "RTH";
      tone = "text-profit border-profit/40 bg-profit/10";
    } else {
      session = "Globex";
      tone = "text-primary border-primary/40 bg-primary/10";
    }
  }

  const cutoffMin = parseTimeMinutes(flattenAt, 15 * 60 + 55);
  let countdown = "";
  if (session !== "Closed" && weekday !== "Sun") {
    const diffMin = cutoffMin - mins;
    if (diffMin > 0) {
      const h = Math.floor(diffMin / 60);
      const m = diffMin % 60;
      countdown = h > 0 ? `Flatten ${h}h ${m}m` : `Flatten ${m}m`;
    } else {
      countdown = "Past cutoff";
    }
  }

  return {
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")} ET`,
    session,
    tone,
    countdown,
  };
}

export default function MarketClock({ flattenAt = "15:55" }) {
  const [snap, setSnap] = useState(null);

  useEffect(() => {
    const tick = () => setSnap(computeMarketStatus(new Date(), flattenAt));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [flattenAt]);

  if (!snap) {
    return (
      <div className="hidden items-center gap-1.5 rounded-md border border-border px-2.5 py-1 font-mono text-[10px] text-muted-foreground md:flex">
        <Clock className="h-3 w-3" />
        <span>--:--:-- ET</span>
      </div>
    );
  }

  return (
    <div className="hidden items-center gap-2 rounded-md border border-border bg-secondary/40 px-2.5 py-1 font-mono text-[10px] tnum md:flex">
      <Clock className="h-3 w-3 text-muted-foreground" />
      <span className="text-foreground">{snap.time}</span>
      <span className={cn("rounded border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em]", snap.tone)}>
        {snap.session}
      </span>
      {snap.countdown ? <span className="hidden text-muted-foreground xl:inline">{snap.countdown}</span> : null}
    </div>
  );
}
