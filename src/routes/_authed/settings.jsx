import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bell, Copy, Database, FlaskConical, Loader2, Lock, RefreshCw, Send, Trash2, Webhook } from "lucide-react";
import { toast } from "sonner";
import ConnectionCard from "@/components/lab/ConnectionCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  clearDemoData,
  getDeskState,
  rotateTvWebhookToken,
  saveSettings,
  seedDemoData,
  testAlertWebhook,
} from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/settings")({
  head: () => ({ meta: [{ title: "Settings · Paperdesk Trading Lab" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [origin, setOrigin] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingIntegrations, setSavingIntegrations] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [demoBusy, setDemoBusy] = useState(null);

  const fetchDesk = useServerFn(getDeskState);
  const patchSettings = useServerFn(saveSettings);
  const sendTestAlert = useServerFn(testAlertWebhook);
  const rotateToken = useServerFn(rotateTvWebhookToken);
  const runSeedDemo = useServerFn(seedDemoData);
  const runClearDemo = useServerFn(clearDemoData);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const load = useCallback(async () => {
    const next = await fetchDesk();
    setData(next);
    setForm({
      starting_balance: next.settings.starting_balance,
      daily_loss_limit: next.settings.daily_loss_limit,
      max_trades_per_day: next.settings.max_trades_per_day,
      flatten_at: next.settings.flatten_at,
      auto_flatten_at_cutoff: Boolean(next.settings.auto_flatten_at_cutoff),
      alert_channel: next.settings.alert_channel || "none",
      alert_webhook_url: "",
      market_data_provider: next.settings.market_data_provider || "default",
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
          auto_flatten_at_cutoff: Boolean(form.auto_flatten_at_cutoff),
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

  const saveAlertsAndData = async () => {
    setSavingIntegrations(true);
    try {
      const payload = {
        id: data.settings.id,
        alert_channel: form.alert_channel,
        market_data_provider: form.market_data_provider,
      };
      if (form.alert_webhook_url.trim()) {
        payload.alert_webhook_url = form.alert_webhook_url.trim();
      }
      await patchSettings({ data: payload });
      await load();
      toast.success("Alerts & market data settings saved");
    } catch (error) {
      toast.error(error?.message ?? "Could not save integration settings");
    } finally {
      setSavingIntegrations(false);
    }
  };

  const onTestAlert = async () => {
    setTestingAlert(true);
    try {
      const res = await sendTestAlert({
        data: {
          alert_channel: form.alert_channel,
          alert_webhook_url: form.alert_webhook_url.trim(),
        },
      });
      if (res.ok) toast.success(`Test alert sent via ${res.channel}`);
      else toast.error(res.error ?? res.reason ?? "Test alert failed");
    } catch (error) {
      toast.error(error?.message ?? "Test alert failed");
    } finally {
      setTestingAlert(false);
    }
  };

  const onRotateToken = async () => {
    setRotatingToken(true);
    try {
      await rotateToken();
      await load();
      toast.success("New TradingView webhook token generated");
    } catch (error) {
      toast.error(error?.message ?? "Could not generate webhook token");
    } finally {
      setRotatingToken(false);
    }
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const onSeedDemo = async () => {
    setDemoBusy("seed");
    try {
      const res = await runSeedDemo();
      await load();
      toast.success(
        `Demo data loaded · ${res.created.strategies} strategies · ${res.created.trades} trades · ${res.created.sources} library sources`,
      );
    } catch (error) {
      toast.error(error?.message ?? "Could not load demo data");
    } finally {
      setDemoBusy(null);
    }
  };

  const onClearDemo = async () => {
    setDemoBusy("clear");
    try {
      const res = await runClearDemo();
      await load();
      const total = res.deleted.trades + res.deleted.signals + res.deleted.strategies + res.deleted.sources;
      toast.success(total ? `Removed ${total} tagged demo record(s)` : "No demo records found");
    } catch (error) {
      toast.error(error?.message ?? "Could not clear demo data");
    } finally {
      setDemoBusy(null);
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

  const providers = data.marketProviders ?? { massiveConfigured: false, databentoConfigured: false };
  const hasSavedWebhook = Boolean(data.settings.has_alert_webhook);
  const tvToken = data.settings.tv_webhook_token || "";
  const webhookEndpoint = origin ? `${origin}/api/tv-webhook${tvToken ? `?token=${tvToken}` : ""}` : "/api/tv-webhook";
  const samplePayload = JSON.stringify(
    {
      ticker: "{{ticker}}",
      action: "{{strategy.order.action}}",
      price: "{{close}}",
      strategy: "SpacemanBTC Key Level",
      message: "TradingView alert triggered on {{ticker}} @ {{close}}",
    },
    null,
    2,
  );

  return (
    <div className="space-y-5">
      <header>
        <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
          Broker · Risk · Alerts · Data · Webhooks
        </p>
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
                  Broker baseline ($)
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
                  Daily loss limit ($)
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
                  Flatten cutoff (ET)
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

            <div className="flex items-start justify-between gap-4 rounded-md border border-border px-3 py-2.5">
              <div>
                <p className="text-[12px]">Auto-flatten open positions at cutoff</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Automatically closes open intraday positions at {form.flatten_at || "15:55"} ET unless a strategy allows overnight holds.
                </p>
              </div>
              <Switch
                checked={form.auto_flatten_at_cutoff}
                onCheckedChange={(value) => setForm({ ...form, auto_flatten_at_cutoff: value })}
              />
            </div>

            <Button size="sm" className="w-full" onClick={saveGuardrails} disabled={saving}>
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Save guardrails
            </Button>
          </div>
        </section>
      </div>

      {/* Real-Time Alerts & Market Data Connectors */}
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card/60">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              <Bell className="h-3.5 w-3.5" />
              Real-Time Alerts (Discord / Telegram)
            </p>
            {hasSavedWebhook ? (
              <span className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.12em] text-profit">
                <Lock className="h-2.5 w-2.5" />
                Saved encrypted
              </span>
            ) : null}
          </div>
          <div className="space-y-3.5 px-4 py-4">
            <div>
              <Label className="text-[12px] text-muted-foreground">Notification Channel</Label>
              <Select value={form.alert_channel} onValueChange={(v) => setForm({ ...form, alert_channel: v })}>
                <SelectTrigger className="mt-1.5 h-9 text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Disabled</SelectItem>
                  <SelectItem value="discord">Discord Webhook</SelectItem>
                  <SelectItem value="telegram">Telegram Bot</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {form.alert_channel !== "none" ? (
              <div>
                <Label htmlFor="alert_url" className="text-[12px] text-muted-foreground">
                  {form.alert_channel === "discord" ? "Discord Webhook URL" : "Telegram Bot Token | Chat ID"}{" "}
                  {hasSavedWebhook ? "(saved — leave blank to keep)" : ""}
                </Label>
                <Input
                  id="alert_url"
                  type="password"
                  autoComplete="new-password"
                  className="mt-1.5 h-9 font-mono text-[12px]"
                  value={form.alert_webhook_url}
                  onChange={(e) => setForm({ ...form, alert_webhook_url: e.target.value })}
                  placeholder={
                    hasSavedWebhook
                      ? "••••••••••••••••••••••••"
                      : form.alert_channel === "discord"
                        ? "https://discord.com/api/webhooks/..."
                        : "123456:ABC-DEF...|987654321"
                  }
                />
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Encrypted at rest and never returned to the browser. Fires on fills, stops/targets, daily loss limits, TradingView alerts, and Kill Switch.
                </p>
              </div>
            ) : null}

            <div className="flex gap-2">
              <Button size="sm" className="flex-1" onClick={saveAlertsAndData} disabled={savingIntegrations}>
                {savingIntegrations ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                Save alerts
              </Button>
              {form.alert_channel !== "none" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="gap-1.5"
                  onClick={onTestAlert}
                  disabled={testingAlert || (!form.alert_webhook_url.trim() && !hasSavedWebhook)}
                >
                  {testingAlert ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                  Send test
                </Button>
              ) : null}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card/60">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              <Database className="h-3.5 w-3.5" />
              Market Data Connector
            </p>
          </div>
          <div className="space-y-3.5 px-4 py-4">
            <div>
              <Label className="text-[12px] text-muted-foreground">Primary Candle Provider</Label>
              <Select
                value={form.market_data_provider}
                onValueChange={(v) => setForm({ ...form, market_data_provider: v })}
              >
                <SelectTrigger className="mt-1.5 h-9 text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default Feed (Built-in OHLCV · Active)</SelectItem>
                  <SelectItem value="massive">
                    Massive.com (formerly Polygon.io) {providers.massiveConfigured ? "· Key Ready" : "· Set MASSIVE_API_KEY"}
                  </SelectItem>
                  <SelectItem value="databento">Databento CME Futures (Beta · falls back to Default)</SelectItem>
                  <SelectItem value="tradovate_md">Tradovate Market Data (Beta · falls back to Default)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Massive.com queries <code className="font-mono">api.massive.com</code> using the server secret{" "}
              <code className="font-mono">MASSIVE_API_KEY</code> (<code className="font-mono">base44 secrets set</code>) and falls back cleanly to the built-in feed when unset.
            </p>
            <Button size="sm" variant="secondary" className="w-full" onClick={saveAlertsAndData} disabled={savingIntegrations}>
              {savingIntegrations ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Save data connector
            </Button>
          </div>
        </section>
      </div>

      {/* TradingView Alert Webhook */}
      <section className="rounded-xl border border-border bg-card/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            <Webhook className="h-3.5 w-3.5" />
            TradingView Alert Webhook
          </p>
          <Button size="sm" variant="secondary" className="h-7 gap-1.5 text-[11px]" onClick={onRotateToken} disabled={rotatingToken}>
            {rotatingToken ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            {tvToken ? "Rotate token" : "Generate webhook URL"}
          </Button>
        </div>
        <div className="space-y-3 px-4 py-4">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Receive TradingView alerts directly inside PaperDesk’s Signal Log, Live Chart markers, and Discord/Telegram notifications. Alerts are logged as{" "}
            <code className="font-mono">pending</code> for review and never bypass your risk caps.
          </p>
          {tvToken ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">Webhook URL (paste in TradingView Alert → Notifications)</Label>
                <div className="flex gap-1.5">
                  <Input readOnly value={webhookEndpoint} className="h-8 font-mono text-[11px]" />
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0 gap-1"
                    onClick={() => copyText(webhookEndpoint, "Webhook URL")}
                  >
                    <Copy className="h-3 w-3" />
                    Copy
                  </Button>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Alert JSON Message Template</Label>
                  <button
                    type="button"
                    onClick={() => copyText(samplePayload, "JSON template")}
                    className="font-mono text-[10px] text-primary hover:underline"
                  >
                    Copy JSON
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-md border border-border bg-secondary/40 p-2.5 font-mono text-[10px] leading-relaxed text-muted-foreground">
                  {samplePayload}
                </pre>
              </div>
            </div>
          ) : (
            <p className="font-mono text-[11px] text-muted-foreground">
              Click “Generate webhook URL” to create a private per-account webhook token.
            </p>
          )}
        </div>
      </section>

      {/* Demo Dataset (1-Click Seed & Clear for Preview / Figma) */}
      <section className="rounded-xl border border-border bg-card/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            <FlaskConical className="h-3.5 w-3.5 text-primary" />
            Demo Dataset (Preview &amp; Figma Capture)
          </p>
          <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
            Tagged · Safe 1-click wipe
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4">
          <p className="max-w-xl text-[12px] leading-relaxed text-muted-foreground">
            Populate Desk, Strategies, Analytics Heatmap, Calendar, Journal, and Library with realistic futures sample data for live demos or Figma capture. Every seeded record is tagged internally so{" "}
            <strong className="font-medium text-foreground">Clear Demo Data</strong> removes only demo items without touching your real trades.
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button size="sm" variant="secondary" className="gap-1.5" onClick={onSeedDemo} disabled={Boolean(demoBusy)}>
              {demoBusy === "seed" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5 text-primary" />}
              Load Demo Data
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 text-muted-foreground hover:text-loss"
              onClick={onClearDemo}
              disabled={Boolean(demoBusy)}
            >
              {demoBusy === "clear" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Clear Demo Data
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card/60 px-4 py-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Security &amp; unattended automation</p>
        <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
          Tradovate passwords, API secrets, and alert webhook URLs are encrypted at rest with AES-256-GCM when{" "}
          <code className="font-mono">CREDENTIAL_ENCRYPTION_KEY</code> is configured via <code className="font-mono">base44 secrets set</code>,
          and are never returned to the browser. For unattended server-side execution when your browser or laptop is closed, configure{" "}
          <code className="font-mono">CRON_SECRET</code> and schedule a 1-minute POST request to <code className="font-mono">/api/bot-tick</code> with
          header <code className="font-mono">x-cron-secret</code>.
        </p>
      </section>
    </div>
  );
}
