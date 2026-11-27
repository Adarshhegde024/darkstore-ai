import { useEffect, useRef, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { X, Send, Sparkles, Loader2 } from "lucide-react";
import aiAssistant from "@/assets/ai-assistant.png";
import { createSSEParser } from "@/lib/sse";
import type { Store } from "@/hooks/useStores";
import { streamLocalAssistantResponse } from "@/lib/aiAssistantEngine";
import { connectionManager } from "@/lib/connectionManager";

interface Message {
  role: "user" | "assistant";
  content: string;
  error?: boolean;
}

interface AIAssistantProps {
  store: Pick<Store, "id" | "code" | "name">;
  onClose: () => void;
}

const greeting = (store: AIAssistantProps["store"]): Message => ({
  role: "assistant",
  content: `Hello! I'm your AI Store Assistant for **${store.code} ${store.name}**, connected to live inventory and sales across the network. Ask me what's running low, what to reorder, or whether another store can cover a shortage.`,
});

const SUGGESTIONS = ["What's running low?", "Top sellers this week?", "Can another store cover our shortages?", "Weekend forecast?"];

/** Render **bold** spans inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}

/** Minimal, safe markdown: paragraphs, bullet and numbered lists, bold, headings. */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className={`ml-4 space-y-0.5 ${list.ordered ? "list-decimal" : "list-disc"}`}>
        {list.items.map((it, i) => <li key={i}>{inline(it)}</li>)}
      </Tag>,
    );
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    blocks.push(
      <p key={blocks.length} className={heading ? "font-semibold" : undefined}>
        {inline(heading ? heading[1] : line)}
      </p>,
    );
  }
  flush();
  return <div className="space-y-2 text-sm">{blocks}</div>;
}

const AIAssistant = ({ store, onClose }: AIAssistantProps) => {
  const [messages, setMessages] = useState<Message[]>(() => [greeting(store)]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const setLast = (update: (m: Message) => Message) =>
    setMessages((prev) => {
      const copy = [...prev];
      copy[copy.length - 1] = update(copy[copy.length - 1]);
      return copy;
    });

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || streaming) return;

    const history = [...messages, { role: "user" as const, content }];
    // Don't feed the greeting or previous errors back to the model.
    const payload = history
      .filter((m, i) => i !== 0 && !m.error)
      .slice(-20)
      .map(({ role, content }) => ({ role, content }));

    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (!connectionManager.isCloudMode()) {
        let soFar = "";
        await streamLocalAssistantResponse(
          content,
          store.id,
          (delta) => {
            soFar += delta;
            setLast((m) => ({ ...m, content: soFar }));
          },
          controller.signal,
        );
        return;
      }

      const base = import.meta.env.VITE_SUPABASE_URL || "https://otqfnajmsemlbsilqtki.supabase.co";
      const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "placeholder-key";
      const resp = await fetch(`${base}/functions/v1/ai-assistant-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
        body: JSON.stringify({ messages: payload, store_id: store.id }),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        let msg = `Request failed (${resp.status})`;
        try {
          msg = (await resp.json())?.error ?? msg;
        } catch {
          /* non-JSON error body */
        }
        throw new Error(msg);
      }

      let soFar = "";
      const parser = createSSEParser((delta) => {
        soFar += delta;
        setLast((m) => ({ ...m, content: soFar }));
      });
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      while (!parser.done) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.flush();
      if (!soFar) throw new Error("Empty response from cloud AI");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      console.warn("Cloud assistant unavailable, streaming from Local DarkStore AI Engine:", err);

      try {
        let soFar = "";
        await streamLocalAssistantResponse(
          content,
          store.id,
          (delta) => {
            soFar += delta;
            setLast((m) => ({ ...m, content: soFar }));
          },
          controller.signal,
        );
      } catch (localErr) {
        setLast(() => ({
          role: "assistant",
          content: `Sorry, I hit an error: ${(err as Error).message}. Please try again.`,
          error: true,
        }));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <Card
      className="fixed bottom-4 right-4 z-50 flex max-h-[min(640px,calc(100vh-2rem))] w-[calc(100vw-2rem)] flex-col border-border bg-card p-4 shadow-glow-ai sm:w-96"
      role="dialog"
      aria-label="AI Assistant"
    >
      <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-3">
          <img src={aiAssistant} alt="" className="h-10 w-10 rounded-full shadow-glow-ai" />
          <div>
            <h3 className="flex items-center gap-2 font-semibold text-foreground">
              AI Assistant
              <Badge className="bg-success/20 text-xs text-success">Live data</Badge>
            </h3>
            <p className="text-xs text-muted-foreground">{store.code} · stock, demand, reorders, transfers</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} className="hover:bg-destructive/20" aria-label="Close assistant">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div ref={scrollRef} className="mb-4 flex-1 space-y-4 overflow-y-auto pr-2" aria-live="polite">
        {messages.map((message, index) => (
          <div key={index} className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}>
            {message.role === "assistant" && (
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-ai shadow-glow-ai">
                <Sparkles className="h-4 w-4 text-primary-foreground" />
              </div>
            )}
            <div
              className={`max-w-[80%] rounded-lg p-3 ${
                message.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : message.error
                    ? "border border-destructive/40 bg-destructive/10 text-foreground"
                    : "bg-secondary text-foreground"
              }`}
            >
              {message.role === "assistant" && !message.content && streaming && index === messages.length - 1 ? (
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Checking live store data…
                </span>
              ) : message.role === "assistant" ? (
                <Markdown text={message.content} />
              ) : (
                <p className="whitespace-pre-wrap text-sm">{message.content}</p>
              )}
            </div>
          </div>
        ))}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about inventory, forecasts..."
          className="flex-1 border-border bg-secondary"
          maxLength={2000}
          aria-label="Message"
        />
        <Button type="submit" disabled={streaming || !input.trim()} className="bg-gradient-ai shadow-glow-ai hover:opacity-90" aria-label="Send">
          {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <Button key={s} variant="outline" size="sm" disabled={streaming} onClick={() => send(s)} className="text-xs">
            {s}
          </Button>
        ))}
      </div>
    </Card>
  );
};

export default AIAssistant;
