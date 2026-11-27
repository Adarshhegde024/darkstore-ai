import { Link, useLocation } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowRight, Radio } from "lucide-react";
import { useChannelSales, useChannels } from "@/hooks/useChannels";
import { channelBreakdown } from "@/lib/channels";
import { storeDayKey } from "@/lib/forecast";
import { formatINR } from "@/lib/metrics";
import { ChannelDot } from "./ChannelCards";

/** Compact "sales by channel" card for the store dashboard. */
export function ChannelMixCard({ storeId }: { storeId: string }) {
  const channels = useChannels();
  const sales = useChannelSales(storeId);
  const { search } = useLocation();
  if (!channels.data || !sales.data) return null;
  const rows = channelBreakdown(channels.data, sales.data, storeDayKey()).filter((r) => r.revenue > 0);
  const total = rows.reduce((a, r) => a + r.revenue, 0);

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Radio className="h-5 w-5 text-primary" /> Sales by channel
          </h3>
          <p className="text-sm text-muted-foreground">Last 7 days · {formatINR(total)}</p>
        </div>
        <Button asChild size="sm" variant="ghost">
          <Link to={{ pathname: "/channels", search }}>Hub <ArrowRight className="ml-1 h-3 w-3" /></Link>
        </Button>
      </div>
      <div className="mb-4 flex h-2.5 overflow-hidden rounded-full bg-secondary">
        {rows.map((r) => (
          <div key={r.channel.id} style={{ width: `${r.sharePct}%`, backgroundColor: r.channel.color }} title={`${r.channel.name} ${r.sharePct}%`} />
        ))}
      </div>
      <div className="space-y-1.5">
        {rows.map((r) => (
          <div key={r.channel.id} className="flex items-center gap-2 text-sm">
            <ChannelDot color={r.channel.color} />
            <span className="flex-1 truncate">{r.channel.name}</span>
            <span className="text-muted-foreground">{r.units} units</span>
            <span className="w-12 text-right font-medium">{r.sharePct}%</span>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-muted-foreground">No channel sales in the last 7 days.</p>}
      </div>
    </Card>
  );
}
