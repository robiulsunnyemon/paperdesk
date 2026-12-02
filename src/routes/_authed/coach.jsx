import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useChat } from "@tanstack/ai-react";
import { Bot, Loader2, Send, ShieldCheck, Sparkles, Trash2, User } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { chatWithCoach } from "@/lib/ai-coach";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/coach")({
  ssr: false,
  head: () => ({ meta: [{ title: "AI Coach · Paperdesk Trading Lab" }] }),
  validateSearch: (search) => ({
    prompt: typeof search.prompt === "string" && search.prompt ? search.prompt : undefined,
  }),
  component: CoachPage,
});

const QUICK_PROMPTS = [
  {
    title: "Morning Drawdown & Timing",
    prompt:
      "Inspect my strategies and run a timing backtest comparing 08:00, 08:15, 08:30, and 09:30 ET entry windows. Which window gives the lowest drawdown (MAE) and best risk-adjusted return?",
  },
  {
    title: "Losing Patterns Review",
    prompt:
      "Review my real trade history, win rates, worst MAE drawdowns, and Library rules. Highlight my biggest losing patterns and concrete rule adjustments to test.",
  },
  {
    title: "Safe Contract Sizing",
    prompt:
      "Based on my current balance, daily loss limit, and recent volatility/MAE, recommend safe contract sizing for MNQ vs NQ and MES without exceeding my risk caps.",
  },
  {
    title: "First-Touch vs Reclaim",
    prompt:
      "Compare First-Touch versus Confirmed-Reclaim entries around SpacemanBTC Key Levels for my active strategy and summarize the drawdown trade-off.",
  },
];

function extractText(message) {
  if (typeof message?.content === "string") return message.content;
  if (!Array.isArray(message?.parts)) return "";
  return message.parts
    .filter((part) => part?.type === "text" && typeof part.content === "string")
    .map((part) => part.content)
    .join("");
}

function CoachPage() {
  const { prompt: initialPrompt } = Route.useSearch();
  const [input, setInput] = useState("");
  const bottomRef = useRef(null);
  const autoSentRef = useRef(false);

  const { messages, sendMessage, isLoading, error, clear } = useChat({
    fetcher: ({ messages: history }, { signal }) =>
      chatWithCoach({ data: { messages: history.slice(-40) }, signal }),
  });

  useEffect(() => {
    if (initialPrompt && !autoSentRef.current) {
      autoSentRef.current = true;
      setInput(initialPrompt);
    }
  }, [initialPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const submit = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || isLoading) return;
    setInput("");
    await sendMessage(text);
  };

  return (
    <div className="flex h-[calc(100vh-148px)] min-h-[540px] flex-col space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Drawdown · Timing · Sizing Advisor
          </p>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-tight">AI Trading Coach</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full border border-profit/30 bg-profit/5 px-2.5 py-1 font-mono text-[10px] text-profit">
            <ShieldCheck className="h-3.5 w-3.5" />
            Advisory only · Risk limits locked
          </span>
          {messages.length ? (
            <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={() => clear()}>
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </Button>
          ) : null}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card/60">
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {!messages.length ? (
            <div className="mx-auto max-w-2xl space-y-5 py-6">
              <div className="text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">
                  <Sparkles className="h-4 w-4" />
                </div>
                <h2 className="mt-3 text-[15px] font-medium">Ask the Coach about your trades, drawdown, or timing</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                  The AI reads your live Journal, active Strategies, Library rules, and can run historical timing backtests to compare earlier vs. later entries and safe contract sizing. It can never override your approved risk caps.
                </p>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => submit(item.prompt)}
                    className="rounded-lg border border-border bg-secondary/30 p-3 text-left transition-colors hover:border-primary/40 hover:bg-secondary/60"
                  >
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-primary">{item.title}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{item.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user";
              const text = extractText(msg);
              return (
                <div key={msg.id} className={cn("flex gap-3", isUser ? "justify-end" : "justify-start")}>
                  {!isUser ? (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                  ) : null}
                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed sm:max-w-[78%]",
                      isUser
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-secondary/40 text-foreground",
                    )}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap">{text}</p>
                    ) : text ? (
                      <div className="space-y-2 text-[13px] leading-relaxed [&_h1]:text-[15px] [&_h1]:font-semibold [&_h2]:text-[14px] [&_h2]:font-semibold [&_h3]:text-[13px] [&_h3]:font-semibold [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-4 [&_code]:rounded [&_code]:bg-background/60 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_table]:font-mono [&_table]:text-[11px] [&_th]:border-b [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_td]:border-b [&_td]:border-border/50 [&_td]:px-2 [&_td]:py-1">
                        <ReactMarkdown>{text}</ReactMarkdown>
                      </div>
                    ) : (
                      <span className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Inspecting journal &amp; running backtest tools…
                      </span>
                    )}
                  </div>
                  {isUser ? (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-muted-foreground">
                      <User className="h-3.5 w-3.5" />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}

          {isLoading && messages[messages.length - 1]?.role === "user" ? (
            <div className="flex items-center gap-2.5 text-muted-foreground">
              <div className="flex h-7 w-7 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              </div>
              <span className="font-mono text-[11px] uppercase tracking-[0.14em]">Analyzing trades &amp; strategies…</span>
            </div>
          ) : null}

          {error ? (
            <p className="rounded-lg border border-loss/40 bg-loss/5 px-3 py-2 font-mono text-[11px] text-loss">
              {error?.message ?? "AI Coach request failed. Please try again."}
            </p>
          ) : null}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-end gap-2 border-t border-border bg-background/60 p-3"
        >
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Ask about expected drawdown (MAE), earlier vs. later entry times, or safe contract sizing..."
            className="min-h-[44px] max-h-32 flex-1 resize-none text-[13px]"
          />
          <Button type="submit" size="sm" className="h-10 gap-1.5 px-4" disabled={isLoading || !input.trim()}>
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Send
          </Button>
        </form>
      </div>
    </div>
  );
}
