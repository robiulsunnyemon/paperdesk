import { useEffect, useState } from "react";
import { Loader2, Paperclip } from "lucide-react";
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

const BLANK = { title: "", kind: "trader", author: "", rules: "", twitter: "", reddit: "", instagram: "", tags: [] };

const TITLES = { trader: "New trader", book: "New book", tutorial: "New tutorial", note: "New note" };

export default function KnowledgeDialog({ open, onOpenChange, source, presetKind, onSaved }) {
  const [form, setForm] = useState(BLANK);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(source ? { ...BLANK, ...source } : { ...BLANK, kind: presetKind ?? "trader" });
    setFile(null);
  }, [open, source, presetKind]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    if (!form.title.trim()) {
      toast.error("Give the source a title");
      return;
    }
    setSaving(true);
    try {
      let fileUri = source?.file_uri ?? "";
      let fileName = source?.file_name ?? "";
      if (file) {
        const uploaded = await base44.integrations.Core.UploadPrivateFile({ file });
        fileUri = uploaded.file_uri;
        fileName = file.name;
      }
      const payload = {
        title: form.title.trim(),
        kind: form.kind,
        author: form.author ?? "",
        rules: form.rules ?? "",
        twitter: (form.twitter ?? "").trim(),
        reddit: (form.reddit ?? "").trim(),
        instagram: (form.instagram ?? "").trim(),
        file_uri: fileUri,
        file_name: fileName,
        tags: form.tags ?? [],
      };
      if (source) await base44.entities.KnowledgeSource.update(source.id, payload);
      else await base44.entities.KnowledgeSource.create(payload);
      toast.success(source ? "Source updated" : "Source added");
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      toast.error(error?.message ?? "Could not save the source");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{source ? "Edit source" : TITLES[form.kind] ?? "New source"}</DialogTitle>
          <DialogDescription>
            Add a trader, a book or your own notes. Upload the file and the bot can pull the mechanical rules out of it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="title" className="text-[12px] text-muted-foreground">
              Title
            </Label>
            <Input
              id="title"
              className="mt-1.5 h-9 text-[13px]"
              value={form.title}
              onChange={(event) => set("title", event.target.value)}
              placeholder="Mind Over Markets"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[12px] text-muted-foreground">Kind</Label>
              <Select value={form.kind} onValueChange={(value) => set("kind", value)}>
                <SelectTrigger className="mt-1.5 h-9 text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="trader">Trader</SelectItem>
                  <SelectItem value="book">Book</SelectItem>
                  <SelectItem value="tutorial">Tutorial</SelectItem>
                  <SelectItem value="note">Note</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="author" className="text-[12px] text-muted-foreground">
                Author
              </Label>
              <Input
                id="author"
                className="mt-1.5 h-9 text-[13px]"
                value={form.author ?? ""}
                onChange={(event) => set("author", event.target.value)}
                placeholder="Jim Dalton"
              />
            </div>
          </div>

          {form.kind === "trader" ? (
            <div className="space-y-2 rounded-md border border-border bg-secondary/30 p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Social profiles</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="twitter" className="text-[11px] text-muted-foreground">
                    X / Twitter
                  </Label>
                  <Input
                    id="twitter"
                    className="mt-1.5 h-9 text-[13px]"
                    value={form.twitter ?? ""}
                    onChange={(event) => set("twitter", event.target.value)}
                    placeholder="@handle"
                  />
                </div>
                <div>
                  <Label htmlFor="reddit" className="text-[11px] text-muted-foreground">
                    Reddit
                  </Label>
                  <Input
                    id="reddit"
                    className="mt-1.5 h-9 text-[13px]"
                    value={form.reddit ?? ""}
                    onChange={(event) => set("reddit", event.target.value)}
                    placeholder="u/handle"
                  />
                </div>
                <div>
                  <Label htmlFor="instagram" className="text-[11px] text-muted-foreground">
                    Instagram
                  </Label>
                  <Input
                    id="instagram"
                    className="mt-1.5 h-9 text-[13px]"
                    value={form.instagram ?? ""}
                    onChange={(event) => set("instagram", event.target.value)}
                    placeholder="@handle"
                  />
                </div>
              </div>
            </div>
          ) : null}

          <div>
            <Label htmlFor="rules" className="text-[12px] text-muted-foreground">
              Rules and notes
            </Label>
            <Textarea
              id="rules"
              className="mt-1.5 min-h-[96px] text-[13px]"
              value={form.rules ?? ""}
              onChange={(event) => set("rules", event.target.value)}
              placeholder="Entry conditions, invalidation, session timing, position sizing."
            />
          </div>

          <div>
            <Label htmlFor="file" className="text-[12px] text-muted-foreground">
              {form.kind === "trader" ? "Profile file or screenshot" : "Book or tutorial file"}
            </Label>
            <label
              htmlFor="file"
              className="mt-1.5 flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 py-2.5 text-[12px] text-muted-foreground hover:border-muted-foreground/40"
            >
              <Paperclip className="h-3.5 w-3.5" />
              {file ? file.name : form.file_name || (form.kind === "trader" ? "Attach a profile or screenshot" : "Attach a PDF or text file")}
            </label>
            <input
              id="file"
              type="file"
              accept={form.kind === "trader" ? ".pdf,.txt,.md,.png,.jpg,.jpeg,.webp" : ".pdf,.txt,.md,.doc,.docx"}
              className="hidden"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <p className="mt-1.5 text-[10px] text-muted-foreground">Stored privately. Only this app can open it.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            {source ? "Save source" : `Add ${form.kind}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}