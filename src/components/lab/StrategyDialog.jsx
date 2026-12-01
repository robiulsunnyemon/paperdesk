import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { INSTRUMENTS } from "@/lib/risk";

const BLANK = {
  name: "",
  description: "",
  instrument: "MES",
  contract: "",
  fast_ema: 9,
  slow_ema: 21,
  atr_period: 14,
  atr_multiplier: 1.5,
  risk_percent: 0.75,
  reward_ratio: 2,
  max_contracts: 3,
  status: "active",
  knowledge_ids: [],
};

const toNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export default function StrategyDialog({ open, onOpenChange, strategy, knowledge, onSaved }) {
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(strategy ? { ...BLANK, ...strategy, contract: strategy.contract ?? "" } : BLANK);
  }, [open, strategy]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const toggleKnowledge = (id) => {
    setForm((current) => ({
      ...current,
      knowledge_ids: current.knowledge_ids.includes(id)
        ? current.knowledge_ids.filter((value) => value !== id)
        : [...current.knowledge_ids, id],
    }));
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast.error("Give the strategy a name");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description,
        instrument: form.instrument,
        contract: form.contract.trim(),
        fast_ema: toNumber(form.fast_ema, 9),
        slow_ema: toNumber(form.slow_ema, 21),
        atr_period: toNumber(form.atr_period, 14),
        atr_multiplier: toNumber(form.atr_multiplier, 1.5),
        risk_percent: toNumber(form.risk_percent, 0.75),
        reward_ratio: toNumber(form.reward_ratio, 2),
        max_contracts: toNumber(form.max_contracts, 3),
        status: form.status,
        knowledge_ids: form.knowledge_ids,
      };
      if (strategy) await base44.entities.Strategy.update(strategy.id, payload);
      else await base44.entities.Strategy.create(payload);
      toast.success(strategy ? "Strategy updated" : "Strategy created");
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      toast.error(error?.message ?? "Could not save the strategy");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{strategy ? "Edit strategy" : "New strategy"}</DialogTitle>
          <DialogDescription>
            Signals come from an EMA cross; the stop is an ATR multiple and the size follows your risk budget.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="name" className="text-[12px] text-muted-foreground">
              Name
            </Label>
            <Input
              id="name"
              className="mt-1.5 h-9 text-[13px]"
              value={form.name}
              onChange={(event) => set("name", event.target.value)}
              placeholder="Opening Drive"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[12px] text-muted-foreground">Instrument</Label>
              <Select value={form.instrument} onValueChange={(value) => set("instrument", value)}>
                <SelectTrigger className="mt-1.5 h-9 font-mono text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INSTRUMENTS.map((symbol) => (
                    <SelectItem key={symbol} value={symbol} className="font-mono text-[13px]">
                      {symbol}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="contract" className="text-[12px] text-muted-foreground">
                Contract (optional)
              </Label>
              <Input
                id="contract"
                className="mt-1.5 h-9 font-mono text-[13px]"
                value={form.contract}
                onChange={(event) => set("contract", event.target.value.toUpperCase())}
                placeholder="Auto front month"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fast" className="text-[12px] text-muted-foreground">
                Fast EMA
              </Label>
              <Input
                id="fast"
                type="number"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.fast_ema}
                onChange={(event) => set("fast_ema", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="slow" className="text-[12px] text-muted-foreground">
                Slow EMA
              </Label>
              <Input
                id="slow"
                type="number"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.slow_ema}
                onChange={(event) => set("slow_ema", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="atr_period" className="text-[12px] text-muted-foreground">
                ATR period
              </Label>
              <Input
                id="atr_period"
                type="number"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.atr_period}
                onChange={(event) => set("atr_period", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="atr_mult" className="text-[12px] text-muted-foreground">
                ATR stop multiple
              </Label>
              <Input
                id="atr_mult"
                type="number"
                step="0.1"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.atr_multiplier}
                onChange={(event) => set("atr_multiplier", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="risk" className="text-[12px] text-muted-foreground">
                Risk per trade (%)
              </Label>
              <Input
                id="risk"
                type="number"
                step="0.05"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.risk_percent}
                onChange={(event) => set("risk_percent", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="rr" className="text-[12px] text-muted-foreground">
                Reward : risk
              </Label>
              <Input
                id="rr"
                type="number"
                step="0.5"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.reward_ratio}
                onChange={(event) => set("reward_ratio", event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="max_ct" className="text-[12px] text-muted-foreground">
                Max contracts
              </Label>
              <Input
                id="max_ct"
                type="number"
                className="mt-1.5 h-9 font-mono text-[13px] tnum"
                value={form.max_contracts}
                onChange={(event) => set("max_contracts", event.target.value)}
              />
            </div>
            <div>
              <Label className="text-[12px] text-muted-foreground">Status</Label>
              <Select value={form.status} onValueChange={(value) => set("status", value)}>
                <SelectTrigger className="mt-1.5 h-9 text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="notes" className="text-[12px] text-muted-foreground">
              Setup notes
            </Label>
            <Textarea
              id="notes"
              className="mt-1.5 min-h-[64px] text-[13px]"
              value={form.description ?? ""}
              onChange={(event) => set("description", event.target.value)}
              placeholder="What this setup looks for and when it should stand down."
            />
          </div>

          {knowledge.length ? (
            <div>
              <Label className="text-[12px] text-muted-foreground">Knowledge attached</Label>
              <div className="mt-2 space-y-1.5">
                {knowledge.map((source) => (
                  <label
                    key={source.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border px-2.5 py-2 text-[12px] hover:border-muted-foreground/40"
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                      checked={form.knowledge_ids.includes(source.id)}
                      onChange={() => toggleKnowledge(source.id)}
                    />
                    <span className="min-w-0 flex-1 truncate">{source.title}</span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">{source.kind}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            {strategy ? "Save strategy" : "Create strategy"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}