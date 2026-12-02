import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownUp,
  BarChart3,
  BookOpen,
  LayoutDashboard,
  Moon,
  NotebookPen,
  OctagonAlert,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { signed } from "@/lib/format";
import { clearDemoData, emergencyKillSwitch, getQuickSearchIndex, runCycle, seedDemoData, syncBroker } from "@/lib/server-fns";

export default function CommandPalette({ open, onOpenChange }) {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const [index, setIndex] = useState(null);

  const loadIndex = useServerFn(getQuickSearchIndex);
  const scanNow = useServerFn(runCycle);
  const syncNow = useServerFn(syncBroker);
  const killAll = useServerFn(emergencyKillSwitch);
  const loadDemo = useServerFn(seedDemoData);
  const wipeDemo = useServerFn(clearDemoData);

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    loadIndex()
      .then(setIndex)
      .catch(() => {});
  }, [open, loadIndex]);

  const go = (to, search) => {
    onOpenChange(false);
    navigate({ to, ...(search ? { search } : {}) });
  };

  const runAction = async (fn, successMsg) => {
    onOpenChange(false);
    try {
      await fn();
      toast.success(successMsg);
    } catch (error) {
      toast.error(error?.message ?? "Action failed");
    }
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Jump to page, search strategies, trades, library, or run action..." />
      <CommandList>
        <CommandEmpty>No matching command or record.</CommandEmpty>

        <CommandGroup heading="Quick Actions">
          <CommandItem onSelect={() => runAction(() => scanNow(), "Strategy scan completed")}>
            <RefreshCw className="h-4 w-4 text-primary" />
            <span>Run Strategy Scan Now</span>
          </CommandItem>
          <CommandItem onSelect={() => runAction(() => syncNow(), "Broker positions synced")}>
            <ArrowDownUp className="h-4 w-4 text-muted-foreground" />
            <span>Sync Broker Fills</span>
          </CommandItem>
          <CommandItem
            onSelect={() => {
              onOpenChange(false);
              setTheme(theme === "light" ? "dark" : "light");
            }}
          >
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            <span>Switch to {theme === "light" ? "Dark" : "Light"} Theme</span>
          </CommandItem>
          <CommandItem
            onSelect={() => runAction(() => killAll(), "Emergency Kill Switch triggered — bot halted & positions flattened")}
          >
            <OctagonAlert className="h-4 w-4 text-loss" />
            <span className="text-loss">Emergency Kill Switch (Flatten All &amp; Stop Bot)</span>
          </CommandItem>
          <CommandItem
            onSelect={() =>
              runAction(async () => {
                await loadDemo();
                window.location.reload();
              }, "Demo dataset loaded — refreshing views")
            }
          >
            <Sparkles className="h-4 w-4 text-primary" />
            <span>Load Demo Data (Figma / Preview)</span>
          </CommandItem>
          <CommandItem
            onSelect={() =>
              runAction(async () => {
                await wipeDemo();
                window.location.reload();
              }, "All tagged demo data removed")
            }
          >
            <Trash2 className="h-4 w-4 text-muted-foreground" />
            <span>Clear All Demo Data (Production Clean)</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => go("/")}>
            <LayoutDashboard className="h-4 w-4" />
            <span>Desk (Live Chart &amp; Bot)</span>
          </CommandItem>
          <CommandItem onSelect={() => go("/strategies")}>
            <SlidersHorizontal className="h-4 w-4" />
            <span>Strategies &amp; Backtester</span>
          </CommandItem>
          <CommandItem onSelect={() => go("/analytics")}>
            <BarChart3 className="h-4 w-4" />
            <span>Analytics &amp; Drawdown Heatmap</span>
          </CommandItem>
          <CommandItem onSelect={() => go("/coach")}>
            <Sparkles className="h-4 w-4 text-primary" />
            <span>AI Trading Coach</span>
          </CommandItem>
          <CommandItem onSelect={() => go("/journal")}>
            <NotebookPen className="h-4 w-4" />
            <span>Trade Journal</span>
          </CommandItem>
          <CommandItem onSelect={() => go("/library")}>
            <BookOpen className="h-4 w-4" />
            <span>Knowledge Library</span>
          </CommandItem>
          <CommandItem onSelect={() => go("/settings")}>
            <Settings className="h-4 w-4" />
            <span>Settings, Alerts &amp; Data Feeds</span>
          </CommandItem>
        </CommandGroup>

        {index?.strategies?.length ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Strategies">
              {index.strategies.map((s) => (
                <CommandItem key={s.id} onSelect={() => go("/strategies")}>
                  <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{s.name}</span>
                  <span className="ml-auto font-mono text-[10px] uppercase text-muted-foreground">
                    {s.instrument} · {s.status}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {index?.sources?.length ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Library">
              {index.sources.map((src) => (
                <CommandItem key={src.id} onSelect={() => go("/library", { q: src.title })}>
                  <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{src.title}</span>
                  <span className="ml-auto font-mono text-[10px] uppercase text-muted-foreground">{src.kind}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        {index?.trades?.length ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Recent Trades">
              {index.trades.slice(0, 8).map((t) => (
                <CommandItem key={t.id} onSelect={() => go("/journal")}>
                  <NotebookPen className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>
                    {t.instrument} {t.side?.toUpperCase()} · {t.strategy_name || "Trade"}
                  </span>
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                    {t.pnl != null ? signed(t.pnl) : t.status}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
