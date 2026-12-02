import { cn } from "@/lib/utils";
import { num, signed, usd } from "@/lib/format";

const SIDE = {
  long: "text-profit",
  short: "text-loss",
};

const ENV_BADGE = {
  paper_sim: { label: "SIM", cls: "border-primary/40 text-primary" },
  demo: { label: "DEMO", cls: "border-amber-500/40 text-amber-400" },
  live: { label: "LIVE", cls: "border-loss/40 text-loss" },
};

export function PositionRow({ position, onClose, busy }) {
  const tone = SIDE[position.side] ?? "text-foreground";
  const env = ENV_BADGE[position.environment] ?? ENV_BADGE.demo;
  const mae = Number(position.mae_dollars);

  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[13px] tracking-wide">{position.instrument}</span>
          <span className={cn("font-mono text-[10px] uppercase tracking-[0.12em]", tone)}>{position.side}</span>
          <span className="font-mono text-[11px] text-muted-foreground tnum">{position.qty} ct</span>
          <span className={cn("rounded border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em]", env.cls)}>
            {env.label}
          </span>
        </div>
        <p className="mt-1 font-mono text-[11px] text-muted-foreground tnum">
          entry {num(position.entry_price)} · stop {num(position.stop_price)} · target {num(position.target_price)}
        </p>
        {Number.isFinite(mae) && mae > 0 ? (
          <p className="mt-0.5 font-mono text-[10px] text-loss tnum">Max drawdown (MAE): -{usd(mae)}</p>
        ) : position.expected_mae ? (
          <p className="mt-0.5 font-mono text-[10px] text-muted-foreground tnum">
            Est. MAE range: ~{usd(position.expected_mae)}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 text-right">
        <p
          className={cn(
            "font-mono text-[13px] tnum",
            position.pnl == null ? "text-muted-foreground" : position.pnl >= 0 ? "text-profit" : "text-loss",
          )}
        >
          {position.pnl == null ? "open" : signed(position.pnl)}
        </p>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{position.strategy_name}</p>
        {onClose ? (
          <button
            type="button"
            onClick={() => onClose(position.id)}
            disabled={busy}
            className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground underline-offset-4 hover:text-loss hover:underline disabled:opacity-40"
          >
            Flatten
          </button>
        ) : null}
      </div>
    </div>
  );
}

const STATUS = {
  filled: "border-profit/40 text-profit",
  pending: "border-primary/40 text-primary",
  skipped: "border-border text-muted-foreground",
  rejected: "border-loss/40 text-loss",
};

export function SignalRow({ signal }) {
  const tone = SIDE[signal.side] ?? "text-foreground";
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 font-mono text-[10px] text-muted-foreground tnum">{signal.time}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-[12px] tracking-wide">{signal.instrument}</span>
          <span className={cn("font-mono text-[10px] uppercase tracking-[0.12em]", tone)}>{signal.side}</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{signal.strategy}</span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{signal.reason}</p>
        {signal.note ? (
          <p className="mt-1 font-mono text-[10px] text-muted-foreground">{signal.note.replace(/\s*\[demo-seed\]/g, "")}</p>
        ) : null}
      </div>
      <span
        className={cn(
          "shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em]",
          STATUS[signal.status] ?? STATUS.skipped,
        )}
      >
        {signal.status}
      </span>
    </div>
  );
}
