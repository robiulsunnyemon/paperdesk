import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import ConnectionCard from "@/components/lab/ConnectionCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDeskState, saveSettings } from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/settings")({
  head: () => ({ meta: [{ title: "Settings · Paperdesk Trading Lab" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  const fetchDesk = useServerFn(getDeskState);
  const patchSettings = useServerFn(saveSettings);

  const load = useCallback(async () => {
    const next = await fetchDesk();
    setData(next);
    setForm({
      starting_balance: next.settings.starting_balance,
      daily_loss_limit: next.settings.daily_loss_limit,
      max_trades_per_day: next.settings.max_trades_per_day,
      flatten_at: next.settings.flatten_at,
    });
    return next;
  }, [fetchDesk]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const patch = async (patchData) => {
    if (!data) return;
    try {
      await patchSettings({ data: { id: data.settings.id, ...patchData } });
      await load();
    } catch (error) {
      toast.error(error?.message ?? "Could not save");
    }
  };

  const saveGuardrails = async () => {
    setSaving(true);
    try {
      await patchSettings({
        data: {
          id: data.settings.id,
          starting_balance: Number(form.starting_balance) || 0,
          daily_loss_limit: Number(form.daily_loss_limit) || 0,
          max_trades_per_day: Number(form.max_trades_per_day) || 0,
          flatten_at: form.flatten_at || "15:55",
        },
      });
      await load();
      toast.success("Guardrails saved");
    } catch (error) {
      toast.error(error?.message ?? "Could not save");
    } finally {
      setSaving(false);
    }
  };

  if (!data || !form) {
    return (
      <div className="flex h-[50vh] items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="font-mono text-[11px] uppercase tracking-[0.18em]">Loading settings</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Broker &amp; risk</p>
        <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">Settings</h1>
      </header>

      <div className="grid gap-3 lg:grid-cols-2">
        <ConnectionCard
          settings={data.settings}
          security={data.security}
          connection={data.connection}
          broker={data.broker}
          onPatch={patch}
          onRefresh={load}
        />

        <section className="rounded-xl border border-border bg-card/60">
          <div className="border-b border-border px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Guardrails</p>
          </div>
          <div className="space-y-4 px-4 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="starting_balance" className="text-[12px] text-muted-foreground">
                  Starting balance
                </Label>
                <Input
                  id="starting_balance"
                  type="number"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.starting_balance}
                  onChange={(event) => setForm({ ...form, starting_balance: event.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="daily_loss_limit" className="text-[12px] text-muted-foreground">
                  Daily loss limit
                </Label>
                <Input
                  id="daily_loss_limit"
                  type="number"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.daily_loss_limit}
                  onChange={(event) => setForm({ ...form, daily_loss_limit: event.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="max_trades" className="text-[12px] text-muted-foreground">
                  Max trades per day
                </Label>
                <Input
                  id="max_trades"
                  type="number"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.max_trades_per_day}
                  onChange={(event) => setForm({ ...form, max_trades_per_day: event.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="flatten_at" className="text-[12px] text-muted-foreground">
                  Flatten before (ET)
                </Label>
                <Input
                  id="flatten_at"
                  type="time"
                  className="mt-1.5 h-9 font-mono text-[13px] tnum"
                  value={form.flatten_at}
                  onChange={(event) => setForm({ ...form, flatten_at: event.target.value })}
                />
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              The bot stops opening new positions once the loss limit, the trade cap or the flatten time is hit. Existing positions
              still carry their own stop and target at the broker.
            </p>
            <Button size="sm" className="w-full" onClick={saveGuardrails} disabled={saving}>
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Save guardrails
            </Button>
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-border bg-card/60 px-4 py-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Security &amp; automation</p>
        <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
          Tradovate passwords and API secrets are encrypted at rest with AES-256-GCM when <code className="font-mono">CREDENTIAL_ENCRYPTION_KEY</code> is
          configured via <code className="font-mono">base44 secrets set</code>, and are never returned to the browser. For unattended
          server-side execution when no tab is open, configure <code className="font-mono">CRON_SECRET</code> and schedule a 1-minute POST
          request to <code className="font-mono">/api/bot-tick</code> with header <code className="font-mono">x-cron-secret</code>.
        </p>
      </section>
    </div>
  );
}