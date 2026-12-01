import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, Lock, Plug, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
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
import { testConnection } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

export default function ConnectionCard({ settings, security, connection, broker, onPatch, onRefresh }) {
  const [testing, setTesting] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [creds, setCreds] = useState({
    tv_username: settings.tv_username ?? "",
    tv_password: "",
    tv_cid: settings.tv_cid ?? "",
    tv_sec: "",
  });
  const test = useServerFn(testConnection);

  useEffect(() => {
    setCreds((current) => ({
      ...current,
      tv_username: settings.tv_username ?? "",
      tv_cid: settings.tv_cid ?? "",
    }));
  }, [settings.tv_username, settings.tv_cid]);

  const setCred = (key, value) => setCreds((current) => ({ ...current, [key]: value }));

  const setEnvironment = async (environment) => {
    if (environment === "live") {
      setLiveOpen(true);
      return;
    }
    await onPatch({ environment });
  };

  const confirmLive = async () => {
    setLiveOpen(false);
    await onPatch({ environment: "live" });
  };

  const connect = async () => {
    setTesting(true);
    try {
      // Only send password / API secret when the user enters a new value; saved secrets stay untouched on the server.
      const patch = {
        tv_username: creds.tv_username.trim(),
        tv_cid: creds.tv_cid.trim(),
      };
      if (creds.tv_password) patch.tv_password = creds.tv_password;
      if (creds.tv_sec) patch.tv_sec = creds.tv_sec;

      await onPatch(patch);
      setCreds((current) => ({ ...current, tv_password: "", tv_sec: "" }));

      const result = await test({ data: { environment: settings.environment } });
      if (result.ok) toast.success(`Connected to ${result.accounts.length} account(s)`);
      else toast.error(result.error ?? "Connection failed");
      await onRefresh();
    } catch (error) {
      toast.error(error?.message ?? "Connection failed");
    } finally {
      setTesting(false);
    }
  };

  const accounts = broker?.accounts ?? [];
  const accountId = settings.account_id || (accounts[0]?.id != null ? String(accounts[0].id) : "");
  const encrypted = Boolean(security?.encryptionConfigured);

  return (
    <section className="rounded-xl border border-border bg-card/60">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Tradovate connection</p>
        <span
          className={cn(
            "flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em]",
            connection.connected ? "text-profit" : "text-muted-foreground"
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", connection.connected ? "bg-profit" : "bg-muted-foreground")} />
          {connection.connected ? "Linked" : "Offline"}
        </span>
      </div>

      <div className="space-y-5 px-4 py-4">
        <div>
          <p className="text-[12px] text-muted-foreground">Environment</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {["demo", "live"].map((environment) => (
              <button
                key={environment}
                type="button"
                onClick={() => setEnvironment(environment)}
                className={cn(
                  "rounded-md border px-3 py-2 text-left transition-colors",
                  settings.environment === environment
                    ? "border-primary bg-secondary"
                    : "border-border hover:border-muted-foreground/40"
                )}
              >
                <span className="block font-mono text-[11px] uppercase tracking-[0.14em]">
                  {environment === "live" ? "Live" : "Demo"}
                </span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  {environment === "live" ? "Real money orders" : "Simulated fills"}
                </span>
              </button>
            ))}
          </div>
        </div>

        {accounts.length ? (
          <div>
            <p className="text-[12px] text-muted-foreground">Account</p>
            <Select
              value={accountId}
              onValueChange={(value) => {
                const account = accounts.find((a) => String(a.id) === value);
                onPatch({ account_id: value, account_name: account?.name ?? null });
              }}
            >
              <SelectTrigger className="mt-2 h-9 text-[13px]">
                <SelectValue placeholder="Choose an account" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((account) => (
                  <SelectItem key={account.id} value={String(account.id)}>
                    {account.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-4 rounded-md border border-border px-3 py-2.5">
          <div>
            <p className="text-[12px]">Route orders automatically</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Off means scans log signals without sending anything to the broker. Live routing uses OCO brackets and blocks simulated feeds.
            </p>
          </div>
          <Switch
            checked={!!settings.auto_execute}
            onCheckedChange={(value) => {
              onPatch({ auto_execute: value });
              if (value) toast("Order routing on — OCO brackets & guardrails active");
            }}
          />
        </div>

        <div className="space-y-2.5 rounded-md border border-border bg-secondary/30 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[12px]">Your Tradovate API access</p>
            <span
              className={cn(
                "flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.14em]",
                encrypted ? "text-profit" : "text-amber-500"
              )}
            >
              {encrypted ? <Lock className="h-2.5 w-2.5" /> : <ShieldAlert className="h-2.5 w-2.5" />}
              {encrypted ? "AES-256 encrypted" : "encryption key unset"}
            </span>
          </div>
          <div>
            <Label htmlFor="tv_username" className="text-[11px] text-muted-foreground">
              Username
            </Label>
            <Input
              id="tv_username"
              className="mt-1 h-9 text-[13px]"
              value={creds.tv_username}
              onChange={(event) => setCred("tv_username", event.target.value)}
              autoComplete="off"
            />
          </div>
          <div>
            <Label htmlFor="tv_password" className="text-[11px] text-muted-foreground">
              Password {settings.has_tv_password ? "(saved — leave blank to keep)" : ""}
            </Label>
            <Input
              id="tv_password"
              type="password"
              className="mt-1 h-9 text-[13px]"
              placeholder={settings.has_tv_password ? "••••••••••••" : "Enter Tradovate password"}
              value={creds.tv_password}
              onChange={(event) => setCred("tv_password", event.target.value)}
              autoComplete="new-password"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="tv_cid" className="text-[11px] text-muted-foreground">
                API key (CID)
              </Label>
              <Input
                id="tv_cid"
                className="mt-1 h-9 text-[13px]"
                value={creds.tv_cid}
                onChange={(event) => setCred("tv_cid", event.target.value)}
                autoComplete="off"
              />
            </div>
            <div>
              <Label htmlFor="tv_sec" className="text-[11px] text-muted-foreground">
                API secret {settings.has_tv_sec ? "(saved)" : ""}
              </Label>
              <Input
                id="tv_sec"
                type="password"
                className="mt-1 h-9 text-[13px]"
                placeholder={settings.has_tv_sec ? "••••••••••••" : "Enter API secret"}
                value={creds.tv_sec}
                onChange={(event) => setCred("tv_sec", event.target.value)}
                autoComplete="new-password"
              />
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Saved secrets are never returned to the browser. Set <code className="font-mono">CREDENTIAL_ENCRYPTION_KEY</code> via{" "}
            <code className="font-mono">base44 secrets set</code> to encrypt stored broker credentials at rest.
          </p>
          {connection.missing?.length ? (
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              Missing · {connection.missing.join(" · ")}
            </p>
          ) : null}
        </div>

        {connection.error ? (
          <p className="rounded-md border border-loss/40 px-3 py-2 font-mono text-[11px] leading-relaxed text-loss">{connection.error}</p>
        ) : null}

        {connection.connected ? (
          <p className="flex items-center gap-1.5 font-mono text-[11px] text-profit">
            <Check className="h-3.5 w-3.5" /> {broker.accountName ?? "Account"} · balance{" "}
            {broker.balance != null ? `$${Number(broker.balance).toFixed(2)}` : "unavailable"}
          </p>
        ) : null}

        <Button size="sm" variant="secondary" className="w-full gap-1.5" onClick={connect} disabled={testing}>
          {testing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plug className="h-3 w-3" />}
          Save &amp; test connection
        </Button>
      </div>

      <Dialog open={liveOpen} onOpenChange={setLiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Switch to live trading?</DialogTitle>
            <DialogDescription>
              Orders will be sent to your funded Tradovate account as atomic OCO brackets. Every entry is sized by your risk settings and
              capped by the daily loss limit, but a live fill is real money.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setLiveOpen(false)}>
              Stay on demo
            </Button>
            <Button size="sm" onClick={confirmLive}>
              Switch to live
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
