import { useEffect, useState } from "react";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  LogOut,
  Moon,
  NotebookPen,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from "lucide-react";
import { useTheme } from "next-themes";
import CommandPalette from "@/components/lab/CommandPalette";
import GlobalSearch from "@/components/lab/GlobalSearch";
import MarketClock from "@/components/lab/MarketClock";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { getQuickSearchIndex } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Desk", icon: LayoutDashboard },
  { to: "/strategies", label: "Strategies", icon: SlidersHorizontal },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/coach", label: "AI Coach", icon: Sparkles },
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/journal", label: "Journal", icon: NotebookPen },
  { to: "/settings", label: "Settings", icon: Settings },
];

function Wordmark({ small = false }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className={cn("font-display leading-none tracking-tight text-foreground", small ? "text-lg" : "text-[23px]")}>
        Paperdesk
      </span>
      <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-muted-foreground">Lab</span>
    </div>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isLight = mounted && theme === "light";

  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-8 w-8 shrink-0 p-0 text-muted-foreground hover:text-foreground"
      onClick={() => setTheme(isLight ? "dark" : "light")}
      aria-label="Toggle light and dark theme"
      title={isLight ? "Switch to dark theme" : "Switch to light theme"}
    >
      {isLight ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
    </Button>
  );
}

export default function Shell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [flattenAt, setFlattenAt] = useState("15:55");
  const loadQuick = useServerFn(getQuickSearchIndex);

  useEffect(() => {
    loadQuick()
      .then((res) => {
        if (res?.flattenAt) setFlattenAt(res.flattenAt);
      })
      .catch(() => {});
  }, [loadQuick]);

  const nav = (compact = false) =>
    NAV.map((item) => {
      const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
      const Icon = item.icon;
      return (
        <Link
          key={item.to}
          to={item.to}
          className={cn(
            "group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors",
            compact && "shrink-0",
            active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
          )}
        >
          <Icon
            className={cn(
              "h-4 w-4 transition-colors",
              active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
            )}
            strokeWidth={1.6}
          />
          {item.label}
        </Link>
      );
    });

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto flex w-full max-w-[1480px]">
        <aside className="sticky top-0 hidden h-screen w-[214px] shrink-0 flex-col border-r border-border px-4 py-6 lg:flex">
          <Wordmark />
          <nav className="mt-9 flex flex-col gap-0.5">{nav()}</nav>
          <div className="mt-auto space-y-2 pt-6">
            <p className="truncate px-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {user?.email ?? ""}
            </p>
            <button
              type="button"
              onClick={logout}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />
              Sign out
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur lg:hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <Wordmark small />
              <div className="flex items-center gap-1">
                <ThemeToggle />
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.6} />
                </button>
              </div>
            </div>
            <div className="flex gap-1 overflow-x-auto px-3 pb-2">{nav(true)}</div>
          </header>

          <div className="border-b border-border bg-background/70">
            <div className="flex items-center gap-2 px-4 py-2.5 sm:px-6 lg:px-10">
              <div className="min-w-0 flex-1">
                <GlobalSearch onOpenPalette={() => setPaletteOpen(true)} />
              </div>
              <MarketClock flattenAt={flattenAt} />
              <div className="hidden lg:block">
                <ThemeToggle />
              </div>
            </div>
          </div>

          <main className="px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            <Outlet />
          </main>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
