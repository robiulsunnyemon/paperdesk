import { useCallback, useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import ConfirmDelete from "@/components/lab/ConfirmDelete";
import KnowledgeCard from "@/components/lab/KnowledgeCard";
import KnowledgeDialog from "@/components/lab/KnowledgeDialog";
import { Button } from "@/components/ui/button";
import { strategyFromSource, summarizeSource } from "@/lib/server-fns";

const KINDS = ["trader", "book", "tutorial", "note"];

export const Route = createFileRoute("/_authed/library")({
  head: () => ({ meta: [{ title: "Library · Paperdesk Trading Lab" }] }),
  validateSearch: (search) => ({
    q: typeof search.q === "string" && search.q ? search.q : undefined,
    add: KINDS.includes(search.add) ? search.add : undefined,
  }),
  component: LibraryPage,
});

function LibraryPage() {
  const { q, add } = Route.useSearch();
  const navigate = useNavigate();
  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [preset, setPreset] = useState("trader");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [extracting, setExtracting] = useState(null);
  const [copying, setCopying] = useState(null);

  const extract = useServerFn(summarizeSource);
  const buildStrategy = useServerFn(strategyFromSource);

  const load = useCallback(async () => {
    const term = q?.trim();
    if (!term) {
      setSources(await base44.entities.KnowledgeSource.list("-created_date", 100));
      return;
    }
    const page = await base44.entities.KnowledgeSource.filter(
      {
        $or: [
          { title: { $regex: term, $options: "i" } },
          { author: { $regex: term, $options: "i" } },
          { summary: { $regex: term, $options: "i" } },
          { rules: { $regex: term, $options: "i" } },
          { tags: { $regex: term, $options: "i" } },
        ],
      },
      { sort: "-created_date", limit: 100 },
    );
    setSources(page.items ?? page);
  }, [q]);

  useEffect(() => {
    setLoading(true);
    load()
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [load]);

  useEffect(() => {
    if (!add) return;
    setEditing(null);
    setPreset(add);
    setOpen(true);
    navigate({ to: "/library", search: q ? { q } : {}, replace: true });
  }, [add]);

  const runExtract = async (source) => {
    setExtracting(source.id);
    try {
      await extract({ data: { sourceId: source.id } });
      await load();
      toast.success("Rules extracted");
    } catch (error) {
      toast.error(error?.message ?? "Could not read that file");
    } finally {
      setExtracting(null);
    }
  };

  const runCopy = async (source) => {
    setCopying(source.id);
    try {
      const result = await buildStrategy({ data: { sourceId: source.id } });
      toast.success(`“${result.strategy.name}” built — review it in Strategies`);
      navigate({ to: "/strategies" });
    } catch (error) {
      toast.error(error?.message ?? "Could not build a strategy from that");
    } finally {
      setCopying(null);
    }
  };

  const remove = async () => {
    if (!pendingDelete) return;
    try {
      await base44.entities.KnowledgeSource.delete(pendingDelete.id);
      setPendingDelete(null);
      await load();
      toast.success("Source deleted");
    } catch (error) {
      toast.error(error?.message ?? "Could not delete the source");
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Traders · books · notes</p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">Library</h1>
        </div>
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => {
            setEditing(null);
            setPreset("trader");
            setOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add source
        </Button>
      </header>

      {q ? (
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-border bg-secondary/60 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Search · {q}
          </span>
          <button
            type="button"
            onClick={() => navigate({ to: "/library", search: {}, replace: true })}
            className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
            Clear
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="flex h-[40vh] items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[11px] uppercase tracking-[0.18em]">Loading library</span>
        </div>
      ) : sources.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {sources.map((source) => (
            <KnowledgeCard
              key={source.id}
              source={source}
              extracting={extracting}
              copying={copying}
              onExtract={runExtract}
              onCopy={runCopy}
              onEdit={(item) => {
                setEditing(item);
                setOpen(true);
              }}
              onDelete={setPendingDelete}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-[13px]">{q ? `Nothing matches “${q}”` : "The library is empty"}</p>
          <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-relaxed text-muted-foreground">
            {q
              ? "Try a trader's name, a book title, or a word from your own notes."
              : "Add a trader you follow, upload a book, or write down your own rules. Attach any of them to a strategy so the bot trades with that thinking in view."}
          </p>
        </div>
      )}

      <KnowledgeDialog open={open} onOpenChange={setOpen} source={editing} presetKind={preset} onSaved={load} />

      <ConfirmDelete
        open={!!pendingDelete}
        onOpenChange={(value) => !value && setPendingDelete(null)}
        title={`Delete ${pendingDelete?.title ?? "this source"}?`}
        description="Strategies that reference it will keep their own settings."
        onConfirm={remove}
      />
    </div>
  );
}