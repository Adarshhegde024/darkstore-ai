import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Grid3x3 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useChannelActions, type Channel, type ChannelListing, type StoreChannel } from "@/hooks/useChannels";
import type { Product } from "@/hooks/useStoreData";
import { ChannelDot } from "./ChannelCards";

const syncDot: Record<string, string> = {
  in_sync: "bg-success",
  pending: "bg-warning animate-pulse",
  error: "bg-destructive",
};

interface Props {
  products: Product[];
  channels: Channel[];
  configs: StoreChannel[];
  listings: ChannelListing[];
}

/** Product × channel grid: what each app currently shows, and whether it's synced. */
export function ListingsMatrix({ products, channels, configs, listings }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const { setListing } = useChannelActions();
  const { toast } = useToast();
  const live = new Map(configs.map((c) => [c.channel_id, c.is_live]));
  const cell = new Map(listings.map((l) => [`${l.product_id}:${l.channel_id}`, l]));
  const counts = listings.reduce(
    (a, l) => ({ ...a, [l.sync_status]: (a[l.sync_status] ?? 0) + 1 }),
    {} as Record<string, number>,
  );

  const toggle = async (l: ChannelListing) => {
    setBusy(l.id);
    try {
      await setListing(l.id, !l.is_listed);
    } catch (e) {
      toast({ title: "Couldn't update listing", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Grid3x3 className="h-5 w-5 text-primary" /> Stock published to each channel
          </h3>
          <p className="text-sm text-muted-foreground">
            One shared stock pool, minus each channel's buffer. Click a cell to list or unlist the product on that channel.
          </p>
        </div>
        <div className="flex gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-success" /> In sync {counts.in_sync ?? 0}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-warning" /> Pending {counts.pending ?? 0}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-destructive" /> Error {counts.error ?? 0}</span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[10rem]">Product</TableHead>
              <TableHead className="text-right">Shared stock</TableHead>
              {channels.map((c) => (
                <TableHead key={c.id} className={`text-center ${live.get(c.id) ? "" : "opacity-50"}`}>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <ChannelDot color={c.color} className="h-2 w-2" /> {c.name.split(" ")[0]}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell className="text-right font-semibold">{p.stock}</TableCell>
                {channels.map((c) => {
                  const l = cell.get(`${p.id}:${c.id}`);
                  if (!l) return <TableCell key={c.id} className="text-center text-muted-foreground">—</TableCell>;
                  return (
                    <TableCell key={c.id} className="p-1 text-center">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            disabled={busy === l.id}
                            onClick={() => toggle(l)}
                            className={`inline-flex w-16 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-sm transition-colors hover:bg-secondary ${
                              !l.is_listed ? "text-muted-foreground line-through" : l.published_qty === 0 ? "text-destructive" : "text-foreground"
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${syncDot[l.sync_status] ?? "bg-muted"}`} />
                            {l.published_qty}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="font-mono text-xs">{l.external_sku} · ₹{Number(l.price)}</p>
                          <p className="text-xs">
                            {!l.is_listed ? "Unlisted. Click to list" : "Listed. Click to unlist"} ·{" "}
                            {l.sync_status === "in_sync" && l.last_synced_at
                              ? `synced ${formatDistanceToNow(new Date(l.last_synced_at), { addSuffix: true })}`
                              : l.sync_status === "error" ? `sync error: ${l.sync_error}` : "waiting to sync"}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
