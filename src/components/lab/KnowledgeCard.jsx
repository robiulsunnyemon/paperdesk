import { Copy, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

const SOCIALS = [
  { key: "twitter", label: "X" },
  { key: "reddit", label: "Reddit" },
  { key: "instagram", label: "Instagram" },
];

function link(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
}

export default function KnowledgeCard({ source, extracting, copying, onExtract, onCopy, onEdit, onDelete }) {
  const socials = SOCIALS.map((item) => ({ ...item, url: link(source[item.key]) })).filter((item) => item.url);

  return (
    <article className="flex flex-col rounded-xl border border-border bg-card/60">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-[14px]">{source.title}</p>
          <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {source.kind}
            {source.author ? ` · ${source.author}` : ""}
          </p>
        </div>
        {source.file_name ? (
          <span className="shrink-0 rounded-full border border-border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
            file
          </span>
        ) : null}
      </div>

      <div className="flex-1 space-y-2 px-4 py-3">
        {socials.length ? (
          <div className="flex flex-wrap gap-1.5">
            {socials.map((item) => (
              <a
                key={item.key}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {item.label} ↗
              </a>
            ))}
          </div>
        ) : null}
        {source.summary ? (
          <p className="text-[12px] leading-relaxed text-muted-foreground">{source.summary.replace(/\s*\[demo-seed\]/g, "")}</p>
        ) : null}
        {source.rules ? (
          <p className="max-h-40 overflow-y-auto whitespace-pre-line text-[12px] leading-relaxed text-muted-foreground">
            {source.rules}
          </p>
        ) : (
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {source.file_name ? "Rules not extracted yet." : "Add the rules this method should follow."}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2.5">
        {source.file_uri ? (
          <Button variant="secondary" size="sm" className="gap-1.5" disabled={extracting === source.id} onClick={() => onExtract(source)}>
            {extracting === source.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            Extract rules
          </Button>
        ) : null}
        {source.rules ? (
          <Button variant="secondary" size="sm" className="gap-1.5" disabled={copying === source.id} onClick={() => onCopy(source)}>
            {copying === source.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Copy className="h-3 w-3" />}
            Copy as strategy
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => onEdit(source)}>
          Edit
        </Button>
        <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => onDelete(source)}>
          Delete
        </Button>
      </div>
    </article>
  );
}