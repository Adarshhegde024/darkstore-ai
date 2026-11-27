import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDistanceToNow } from "date-fns";
import { Inbox, MapPin, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useChannelActions, type Channel, type ChannelOrder } from "@/hooks/useChannels";
import { NEXT_STATUS, canCancel } from "@/lib/channels";
import { formatINR } from "@/lib/metrics";
import { ChannelBadge } from "./ChannelCards";

const statusClass: Record<string, string> = {
  accepted: "bg-primary/20 text-primary",
  packed: "bg-warning/20 text-warning",
  dispatched: "bg-blue-500/20 text-blue-400",
  delivered: "bg-success/20 text-success",
  cancelled: "bg-muted text-muted-foreground",
  rejected: "bg-destructive/20 text-destructive",
  received: "bg-muted text-muted-foreground",
};

interface Props {
  orders: ChannelOrder[];
  channels: Channel[];
}

export function OrderFeed({ orders, channels }: Props) {
  const [filter, setFilter] = useState("open");
  const [busy, setBusy] = useState<string | null>(null);
  const { updateOrderStatus } = useChannelActions();
  const { toast } = useToast();
  const byId = new Map(channels.map((c) => [c.id, c]));

  // Highlight orders that arrived since the last render.
  const seen = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  if (seen.current) for (const o of orders) if (!seen.current.has(o.id)) fresh.add(o.id);
  useEffect(() => {
    seen.current = new Set(orders.map((o) => o.id));
  }, [orders]);

  const shown = orders.filter((o) =>
    filter === "all" ? true
      : filter === "open" ? ["accepted", "packed", "dispatched"].includes(o.status)
        : filter === "problems" ? ["rejected", "cancelled"].includes(o.status)
          : o.channel_id === filter,
  );

  const move = async (o: ChannelOrder, status: string) => {
    setBusy(o.id);
    try {
      await updateOrderStatus(o.id, status);
    } catch (e) {
      toast({ title: "Couldn't update order", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Inbox className="h-5 w-5 text-primary" /> Live order feed
          </h3>
          <p className="text-sm text-muted-foreground">Every channel's orders in one queue, updated in real time</p>
        </div>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-44" aria-label="Filter orders"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open orders</SelectItem>
            <SelectItem value="all">All orders</SelectItem>
            <SelectItem value="problems">Rejected / cancelled</SelectItem>
            {channels.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1" aria-live="polite">
        {shown.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No orders here yet.</p>}
        {shown.map((o) => {
          const ch = byId.get(o.channel_id);
          const next = NEXT_STATUS[o.status];
          return (
            <div
              key={o.id}
              className={`rounded-lg border border-border bg-secondary/30 p-3 ${fresh.has(o.id) ? "duration-700 animate-in fade-in slide-in-from-top-2 ring-1 ring-primary/50" : ""}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {ch && <ChannelBadge channel={ch} />}
                <span className="font-mono text-xs text-muted-foreground">{o.external_order_id}</span>
                <Badge className={`capitalize ${statusClass[o.status] ?? ""}`}>{o.status}</Badge>
                <span className="ml-auto text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(o.placed_at), { addSuffix: true })}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="text-foreground">
                    {o.channel_order_items.map((i) => `${i.quantity}× ${i.name}`).join(", ") || "—"}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    {o.customer_area && <><MapPin className="h-3 w-3" /> {o.customer_area} · </>}
                    {o.status === "rejected" ? <span className="text-destructive">{o.reject_reason}</span> : formatINR(Number(o.total))}
                  </p>
                </div>
                <div className="flex gap-1">
                  {next && (
                    <Button size="sm" variant="secondary" disabled={busy === o.id} onClick={() => move(o, next.status)}>
                      {next.label}
                    </Button>
                  )}
                  {canCancel(o.status) && (
                    <Button size="icon" variant="ghost" className="h-8 w-8" disabled={busy === o.id} onClick={() => move(o, "cancelled")} aria-label="Cancel order">
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
