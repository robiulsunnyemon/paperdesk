import { useEffect, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { BookOpen, FileText, GraduationCap, Plus, Search, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

const KINDS = [
  { value: "trader", label: "Add a trader", icon: UserRound },
  { value: "book", label: "Add a book", icon: BookOpen },
  { value: "tutorial", label: "Add a tutorial", icon: GraduationCap },
  { value: "note", label: "Add a note", icon: FileText },
];

export default function GlobalSearch({ onOpenPalette }) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.search });
  const active = pathname === "/library" && typeof search?.q === "string" ? search.q : "";
  const [value, setValue] = useState(active);

  useEffect(() => {
    setValue(active);
  }, [pathname, active]);

  const change = (next) => {
    setValue(next);
    if (pathname === "/library") {
      const term = next.trim();
      navigate({ to: "/library", search: term ? { q: term } : {}, replace: true });
    }
  };

  return (
    <div className="flex items-center gap-2">
      <form onSubmit={(event) => event.preventDefault()} className="relative min-w-0 flex-1 sm:max-w-md">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.6} />
        <Input
          id="global-search"
          value={value}
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              const term = value.trim();
              navigate({ to: "/library", search: term ? { q: term } : {} });
            }
          }}
          placeholder="Search library or press Ctrl+K for commands"
          className="h-9 border-border bg-secondary/50 pl-8 pr-14 text-[13px] placeholder:text-muted-foreground/70"
        />
        {onOpenPalette ? (
          <button
            type="button"
            onClick={onOpenPalette}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border bg-background/80 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground hover:text-foreground"
            title="Open Command Palette (Ctrl+K)"
          >
            Ctrl+K
          </button>
        ) : null}
      </form>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="secondary" className="ml-auto shrink-0 gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {KINDS.map((kind) => {
            const Icon = kind.icon;
            return (
              <DropdownMenuItem
                key={kind.value}
                className="gap-2 text-[12px]"
                onSelect={() => navigate({ to: "/library", search: { add: kind.value } })}
              >
                <Icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.6} />
                {kind.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
