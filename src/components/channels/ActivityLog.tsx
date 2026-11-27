import { Card } from "@/components/ui/card";
import { formatDistanceToNow } from "date-fns";
import { Activity, ArrowDownToLine, ArrowUpFromLine, Ban, RefreshCw, Settings, TriangleAlert } from "lucide-react";
import type { Channel, ChannelEvent } from "@/hooks/useChannels";
import { ChannelDot } from "./ChannelCards";

const icon: Record<string, { Icon: typeof Activity; cls: string }> = {
  order_in: { Icon: ArrowDownToLine, cls: "text-success" },
  order_rejected: { Icon: Ban, cls: "text-destructive" },
  order_status: { Icon: ArrowUpFromLine, cls: "text-primary" },
  sync: { Icon: RefreshCw, cls: "text-muted-foreground" },
  sync_error: { Icon: TriangleAlert, cls: "text-destructive" },
  config: { Icon: Settings, cls: "text-warning" },
};

export function ActivityLog({ events, channels }: { events: ChannelEvent[]; channels: Channel[] }) {
  const byId = new Map(channels.map((c) => [c.id, c]));
  return (
    <Card className="border-border bg-card p-6">
      <h3 className="mb-1 flex items-center gap-2 text-lg font-semibold text-foreground">
        <Activity className="h-5 w-5 text-primary" /> Sync activity
      </h3>
      <p className="mb-4 text-sm text-muted-foreground">Orders in, stock pushed out</p>
      <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
        {events.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No activity yet.</p>}
        {events.map((e) => {
          const { Icon, cls } = icon[e.kind] ?? icon.sync;
          const ch = e.channel_id ? byId.get(e.channel_id) : undefined;
          return (
            <div key={e.id} className="flex gap-2 text-xs">
              <Icon className={`mt-0.5 h-3.5 w-3.5 flex-shrink-0 ${cls}`} />
              <div className="min-w-0 flex-1">
                <p className="text-foreground">
                  {ch && <ChannelDot color={ch.color} className="mr-1 h-1.5 w-1.5 align-middle" />}
                  {e.message}
                </p>
                <p className="text-muted-foreground">{formatDistanceToNow(new Date(e.created_at), { addSuffix: true })}</p>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
