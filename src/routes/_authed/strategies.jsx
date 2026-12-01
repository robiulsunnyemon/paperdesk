import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import ConfirmDelete from "@/components/lab/ConfirmDelete";
import StrategyDialog from "@/components/lab/StrategyDialog";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authed/strategies")({
  head: () => ({ meta: [{ title: "Strategies · Paperdesk Trading Lab" }] }),
  component: StrategiesPage,
});

function StrategiesPage() {
  const [strategies, setStrategies] = useState([]);
  const [knowledge, setKnowledge] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);

  const load = useCallback(async () => {
    const [list, sources] = await Promise.all([
      base44.entities.Strategy.list("-created_date", 100),
      base44.entities.KnowledgeSource.list("-created_date", 100),
    ]);
    setStrategies(list);
    setKnowledge(sources);
  }, []);

  useEffect(() => {
    load()
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [load]);

  const toggleStatus = async (strategy) => {
    try {
      await base44.entities.Strategy.update(strategy.id, {
        status: strategy.status === "active" ? "paused" : "active",
      });
      await load();
    } catch (error) {
      toast.error(error?.message ?? "Could not update the strategy");
    }
  };

  const remove = async () => {
    if (!pendingDelete) return;
    try {
      await base44.entities.Strategy.delete(pendingDelete.id);
      setPendingDelete(null);
      await load();
      toast.success("Strategy deleted");
    } catch (error) {
      toast.error(error?.message ?? "Could not delete the strategy");
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Signal engine</p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">Strategies</h1>
        </div>
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          New strategy
        </Button>
      </header>

      {loading ? (
        <div className="flex h-[40vh] items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[11px] uppercase tracking-[0.18em]">Loading strategies</span>
        </div>
      ) : strategies.length ? (
        <div className="divide-y divide-border rounded-xl border border-border bg-card/60">
          {strategies.map((strategy) => (
            <div key={strategy.id} className="flex flex-wrap items-start justify-between gap-4 px-4 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[14px]">{strategy.name}</p>
                  <span
                    className={
                      strategy.status === "active"
                        ? "rounded-full border border-profit/40 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-profit"
                        : "rounded-full border border-border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground"
                    }
                  >
                    {strategy.status}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                  {strategy.instrument} · EMA {strategy.fast_ema}/{strategy.slow_ema} · ATR {strategy.atr_multiplier}x
                  {strategy.atr_period} · risk {strategy.risk_percent}% · {strategy.reward_ratio}R · max {strategy.max_contracts} ct
                </p>
                {strategy.description ? (
                  <p className="mt-1.5 max-w-xl text-[12px] leading-relaxed text-muted-foreground">{strategy.description}</p>
                ) : null}
                {strategy.knowledge_ids?.length ? (
                  <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    {strategy.knowledge_ids.length} source{strategy.knowledge_ids.length === 1 ? "" : "s"} attached
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => toggleStatus(strategy)}>
                  {strategy.status === "active" ? "Pause" : "Resume"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditing(strategy);
                    setOpen(true);
                  }}
                >
                  Edit
                </Button>
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setPendingDelete(strategy)}>
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-[13px]">No strategies yet</p>
          <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-relaxed text-muted-foreground">
            A strategy is an EMA cross, an ATR stop, and a risk budget. Build one and the bot will scan it on every cycle.
          </p>
        </div>
      )}

      <StrategyDialog
        open={open}
        onOpenChange={setOpen}
        strategy={editing}
        knowledge={knowledge}
        onSaved={load}
      />

      <ConfirmDelete
        open={!!pendingDelete}
        onOpenChange={(value) => !value && setPendingDelete(null)}
        title={`Delete ${pendingDelete?.name ?? "this strategy"}?`}
        description="The strategy stops scanning immediately. Trades it already opened stay open at the broker."
        onConfirm={remove}
      />
    </div>
  );
}