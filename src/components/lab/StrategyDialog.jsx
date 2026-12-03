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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_WATCHED_LEVELS, KEY_LEVEL_META } from "@/lib/indicators";
import { INSTRUMENTS } from "@/lib/risk";

const TIMEFRAMES = [
  { value: "1m", label: "1m" },
  { value: "3m", label: "3m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1h" },
  { value: "4h", label: "4h" },
  { value: "1d", label: "1D" },
];

const BLANK = {
  name: "",
  description: "",
  instrument: "MNQ",
  contract: "",
  strategy_type: "session_key_level",
  timeframe: "15m",
  entry_mode: "confirmed_reclaim",
  watched_levels: DEFAULT_WATCHED_LEVELS,
  session_start: "08:15",
  session_end: "11:50",
  use_vwap_filter: false,
  use_volume_filter: false,
  use_rsi_filter: false,
  fast_ema: 9,
  slow_ema: 21,
  atr_period: 14,
  atr_multiplier: 1.5,
  risk_percent: 1.0,
  reward_ratio: 2,
  fixed_contracts: 0,
  max_contracts: 3,
  breakeven_r: 0,
  trailing_stop: false,
  overnight_allowed: false,
  review_status: "approved",
  status: "paused",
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
    if (strategy) {
      setForm({
        ...BLANK,
        ...strategy,
        contract: strategy.contract ?? "",
        strategy_type: strategy.strategy_type ?? "ema_cross",
        timeframe: strategy.timeframe ?? "5m",
        entry_mode: strategy.entry_mode ?? "confirmed_reclaim",
        watched_levels:
          Array.isArray(strategy.watched_levels) && strategy.watched_levels.length
            ? strategy.watched_levels
            : DEFAULT_WATCHED_LEVELS,
        session_start: strategy.session_start ?? "",
        session_end: strategy.session_end ?? "",
        knowledge_ids: Array.isArray(strategy.knowledge_ids) ? strategy.knowledge_ids : [],
      });
    } else {
      setForm(BLANK);
    }
  }, [open, strategy]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const toggleLevel = (key) => {
    setForm((current) => ({
      ...current,
      watched_levels: current.watched_levels.includes(key)
        ? current.watched_levels.filter((item) => item !== key)
        : [...current.watched_levels, key],
    }));
  };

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
        strategy_type: form.strategy_type,
        timeframe: form.timeframe,
        entry_mode: form.entry_mode,
        watched_levels: form.strategy_type === "session_key_level" ? form.watched_levels : [],
        session_start: (form.session_start ?? "").trim(),
        session_end: (form.session_end ?? "").trim(),
        use_vwap_filter: Boolean(form.use_vwap_filter),
        use_volume_filter: Boolean(form.use_volume_filter),
        use_rsi_filter: Boolean(form.use_rsi_filter),
        fast_ema: toNumber(form.fast_ema, 9),
        slow_ema: toNumber(form.slow_ema, 21),
        atr_period: toNumber(form.atr_period, 14),
        atr_multiplier: toNumber(form.atr_multiplier, 1.5),
        risk_percent: toNumber(form.risk_percent, 1),
        reward_ratio: toNumber(form.reward_ratio, 2),
        fixed_contracts: Math.max(0, Math.floor(toNumber(form.fixed_contracts, 0))),
        max_contracts: Math.max(1, Math.floor(toNumber(form.max_contracts, 3))),
        breakeven_r: Math.max(0, toNumber(form.breakeven_r, 0)),
        trailing_stop: Boolean(form.trailing_stop),
        overnight_allowed: Boolean(form.overnight_allowed),
        review_status: form.review_status || "approved",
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{strategy ? "Edit strategy" : "New strategy"}</DialogTitle>
          <DialogDescription>
            Configure SpacemanBTC key-level setups, ORB breakouts, or EMA crosses with explicit session windows and risk caps.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="setup" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="setup">Setup &amp; Levels</TabsTrigger>
            <TabsTrigger value="filters">Session &amp; Filters</TabsTrigger>
            <TabsTrigger value="risk">Risk &amp; Exits</TabsTrigger>
          </TabsList>

          <TabsContent value="setup" className="mt-4 space-y-4">
            <div>
              <Label htmlFor="name" className="text-[12px] text-muted-foreground">
                Strategy Name
              </Label>
              <Input
                id="name"
                className="mt-1.5 h-9 text-[13px]"
                value={form.name}
                onChange={(event) => set("name", event.target.value)}
                placeholder="NQ Morning Key Level Reclaim"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-[12px] text-muted-foreground">Strategy Engine</Label>
                <Select value={form.strategy_type} onValueChange={(value) => set("strategy_type", value)}>
                  <SelectTrigger className="mt-1.5 h-9 text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="session_key_level">Session Key Levels (SpacemanBTC)</SelectItem>
                    <SelectItem value="orb_breakout">Opening Range Breakout (ORB)</SelectItem>
                    <SelectItem value="ema_cross">EMA Crossover</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[12px] text-muted-foreground">Timeframe</Label>
                <Select value={form.timeframe} onValueChange={(value) => set("timeframe", value)}>
                  <SelectTrigger className="mt-1.5 h-9 font-mono text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEFRAMES.map((tf) => (
                      <SelectItem key={tf.value} value={tf.value} className="font-mono text-[13px]">
                        {tf.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
                  placeholder="Auto front month (e.g. NQZ6)"
                />
              </div>
            </div>

            {form.strategy_type === "session_key_level" ? (
              <div className="space-y-3 rounded-lg border border-border bg-secondary/20 p-3">
                <div>
                  <Label className="text-[12px] text-muted-foreground">Entry Confirmation Mode</Label>
                  <Select value={form.entry_mode} onValueChange={(value) => set("entry_mode", value)}>
                    <SelectTrigger className="mt-1.5 h-9 text-[12px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="confirmed_reclaim">Confirmed Sweep &amp; Reclaim (closed bar)</SelectItem>
                      <SelectItem value="first_touch">First Touch Rebound / Rejection</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    Watched Key Levels ({form.watched_levels.length})
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {KEY_LEVEL_META.map((lvl) => (
                      <label
                        key={lvl.key}
                        className="flex cursor-pointer items-center gap-1.5 rounded border border-border px-2 py-1 text-[11px] hover:border-muted-foreground/40"
                      >
                        <input
                          type="checkbox"
                          checked={form.watched_levels.includes(lvl.key)}
                          onChange={() => toggleLevel(lvl.key)}
                          className="h-3 w-3 accent-[hsl(var(--primary))]"
                        />
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: lvl.color }} />
                        <span className="truncate">{lvl.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {form.strategy_type === "ema_cross" ? (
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
              </div>
            ) : null}

            <div>
              <Label htmlFor="notes" className="text-[12px] text-muted-foreground">
                Setup Notes &amp; Provenance
              </Label>
              <Textarea
                id="notes"
                className="mt-1.5 min-h-[60px] text-[13px]"
                value={form.description ?? ""}
                onChange={(event) => set("description", event.target.value)}
                placeholder="What this setup waits for and where the rule came from."
              />
            </div>
          </TabsContent>

          <TabsContent value="filters" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="session_start" className="text-[12px] text-muted-foreground">
                  Session Start (ET)
                </Label>
                <Input
                  id="session_start"
                  type="time"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.session_start}
                  onChange={(event) => set("session_start", event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="session_end" className="text-[12px] text-muted-foreground">
                  Session End (ET)
                </Label>
                <Input
                  id="session_end"
                  type="time"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.session_end}
                  onChange={(event) => set("session_end", event.target.value)}
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Leave blank to scan all day, or set a morning window (e.g. 08:15 – 11:50 ET) to avoid afternoon chop.
            </p>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                <div>
                  <p className="text-[12px]">VWAP Trend Filter</p>
                  <p className="text-[11px] text-muted-foreground">Longs only above intraday VWAP, shorts only below.</p>
                </div>
                <Switch checked={Boolean(form.use_vwap_filter)} onCheckedChange={(v) => set("use_vwap_filter", v)} />
              </div>

              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                <div>
                  <p className="text-[12px]">Volume Confirmation Filter</p>
                  <p className="text-[11px] text-muted-foreground">Require signal bar volume ≥ 1.15× 20-bar average.</p>
                </div>
                <Switch checked={Boolean(form.use_volume_filter)} onCheckedChange={(v) => set("use_volume_filter", v)} />
              </div>

              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                <div>
                  <p className="text-[12px]">RSI Exhaustion Guard</p>
                  <p className="text-[11px] text-muted-foreground">Skip longs if RSI &gt; 72 and skip shorts if RSI &lt; 28.</p>
                </div>
                <Switch checked={Boolean(form.use_rsi_filter)} onCheckedChange={(v) => set("use_rsi_filter", v)} />
              </div>

              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                <div>
                  <p className="text-[12px]">Allow Overnight Hold</p>
                  <p className="text-[11px] text-muted-foreground">Off by default — intraday setups flatten before cutoff.</p>
                </div>
                <Switch checked={Boolean(form.overnight_allowed)} onCheckedChange={(v) => set("overnight_allowed", v)} />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="risk" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="atr_period" className="text-[12px] text-muted-foreground">
                  ATR Period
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
                  ATR Stop Multiple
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
                  step="0.1"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.risk_percent}
                  onChange={(event) => set("risk_percent", event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="rr" className="text-[12px] text-muted-foreground">
                  Reward : Risk (R)
                </Label>
                <Input
                  id="rr"
                  type="number"
                  step="0.25"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.reward_ratio}
                  onChange={(event) => set("reward_ratio", event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="fixed_ct" className="text-[12px] text-muted-foreground">
                  Fixed Contracts (0 = auto)
                </Label>
                <Input
                  id="fixed_ct"
                  type="number"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.fixed_contracts}
                  onChange={(event) => set("fixed_contracts", event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="max_ct" className="text-[12px] text-muted-foreground">
                  Max Contracts (Hard Cap)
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
                <Label htmlFor="be_r" className="text-[12px] text-muted-foreground">
                  Move Stop to Breakeven (R)
                </Label>
                <Input
                  id="be_r"
                  type="number"
                  step="0.25"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.breakeven_r}
                  onChange={(event) => set("breakeven_r", event.target.value)}
                  placeholder="0 = off"
                />
              </div>
              <div>
                <Label className="text-[12px] text-muted-foreground">Status</Label>
                <Select value={form.status} onValueChange={(value) => set("status", value)}>
                  <SelectTrigger className="mt-1.5 h-9 text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active (Scanning)</SelectItem>
                    <SelectItem value="paused">Paused (Review / Test)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
              <div>
                <p className="text-[12px]">ATR Trailing Stop (Backtest &amp; Paper Sim)</p>
                <p className="text-[11px] text-muted-foreground">Trails stop behind price in profitable moves.</p>
              </div>
              <Switch checked={Boolean(form.trailing_stop)} onCheckedChange={(v) => set("trailing_stop", v)} />
            </div>

            {knowledge.length ? (
              <div>
                <Label className="text-[12px] text-muted-foreground">Knowledge Sources Attached</Label>
                <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto">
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
          </TabsContent>
        </Tabs>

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
