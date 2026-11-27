import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Key, Link2, Play, Radio, RefreshCw, Square } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import AppHeader from "@/components/AppHeader";
import { ChannelCards } from "@/components/channels/ChannelCards";
import { OrderFeed } from "@/components/channels/OrderFeed";
import { ListingsMatrix } from "@/components/channels/ListingsMatrix";
import { ActivityLog } from "@/components/channels/ActivityLog";
import { WebhookSetupDialog } from "@/components/channels/WebhookSetupDialog";
import { ChannelCredentialsDialog } from "@/components/channels/ChannelCredentialsDialog";
import { useToast } from "@/hooks/use-toast";
import { useCurrentStore } from "@/hooks/useStores";
import { useProducts } from "@/hooks/useStoreData";
import {
  useChannelActions,
  useChannelEvents,
  useChannelOrders,
  useChannelRealtime,
  useChannelSales,
  useChannels,
  useListings,
  useStoreChannels,
} from "@/hooks/useChannels";
import { channelBreakdown, orderStats, storeMidnightIso } from "@/lib/channels";
import { storeDayKey } from "@/lib/forecast";
import { formatINR } from "@/lib/metrics";

const SIM_INTERVAL_MS = 3500;

const ChannelsPage = () => {
  const { store, storeId } = useCurrentStore();
  useChannelRealtime(storeId);
  const channels = useChannels();
  const configs = useStoreChannels(storeId);
  const listings = useListings(storeId);
  const orders = useChannelOrders(storeId);
  const events = useChannelEvents(storeId);
  const sales = useChannelSales(storeId);
  const products = useProducts(storeId);
  const { simulate, syncNow } = useChannelActions();
  const { toast } = useToast();

  const [simulating, setSimulating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [credsOpen, setCredsOpen] = useState(false);
  const inFlight = useRef(false);

  // Stop the simulator when switching stores.
  useEffect(() => setSimulating(false), [storeId]);

  // Live simulation: a few orders from random channels every few seconds.
  useEffect(() => {
    if (!simulating || !storeId) return;
    const tick = async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        await simulate(storeId);
      } catch (e) {
        setSimulating(false);
        toast({ title: "Simulator stopped", description: (e as Error).message, variant: "destructive" });
      } finally {
        inFlight.current = false;
      }
    };
    tick();
    const id = setInterval(tick, SIM_INTERVAL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulating, storeId]);

  // Auto-push: when stock changes leave listings pending, sync them shortly after.
  const pendingCount = (listings.data ?? []).filter((l) => l.sync_status === "pending").length;
  useEffect(() => {
    if (!storeId || simulating || pendingCount === 0) return;
    const t = setTimeout(() => {
      syncNow(storeId).catch(() => {
        /* surfaced via the activity log / manual sync */
      });
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, simulating, pendingCount]);

  const manualSync = async () => {
    if (!storeId) return;
    setSyncing(true);
    try {
      const r = await syncNow(storeId);
      const n = r.reduce((a, s) => a + s.count, 0);
      toast({ title: n ? `Pushed ${n} stock update${n === 1 ? "" : "s"}` : "Everything is already in sync" });
    } catch (e) {
      toast({ title: "Sync failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  };

  const today = storeDayKey();
  const data = useMemo(() => {
    if (!channels.data || !sales.data || !orders.data) return null;
    return {
      breakdown: channelBreakdown(channels.data, sales.data, today),
      stats: orderStats(orders.data, storeMidnightIso(today)),
    };
  }, [channels.data, sales.data, orders.data, today]);

  const error = channels.error ?? configs.error ?? listings.error ?? orders.error ?? events.error ?? sales.error;
  const loading = !storeId || !data || !configs.data || !listings.data || !products.data;
  const listingTotal = listings.data?.length ?? 0;
  const inSyncPct = listingTotal ? Math.round(((listings.data ?? []).filter((l) => l.sync_status === "in_sync").length / listingTotal) * 100) : 100;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="container mx-auto space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-bold text-foreground">
              <Radio className="h-6 w-6 text-primary" /> Channel Hub
              {store && <Badge variant="secondary" className="font-mono">{store.code}</Badge>}
            </h2>
            <p className="text-sm text-muted-foreground">
              One inventory, every delivery app. Orders from every channel draw on the same stock, and availability is
              re-published to every channel the moment it changes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setCredsOpen(true)}>
              <Key className="mr-1 h-4 w-4" /> Partner Credentials
            </Button>
            <Button variant="outline" onClick={() => setSetupOpen(true)}>
              <Link2 className="mr-1 h-4 w-4" /> Connect a channel
            </Button>
            <Button variant="outline" onClick={manualSync} disabled={syncing || !storeId}>
              <RefreshCw className={`mr-1 h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
              Sync now{pendingCount ? ` (${pendingCount})` : ""}
            </Button>
            <Button
              onClick={() => setSimulating((s) => !s)}
              disabled={!storeId}
              className={simulating ? "bg-destructive hover:bg-destructive/90" : "bg-gradient-ai shadow-glow-ai hover:opacity-90"}
            >
              {simulating ? <Square className="mr-1 h-4 w-4" /> : <Play className="mr-1 h-4 w-4" />}
              {simulating ? "Stop live orders" : "Start live orders"}
            </Button>
          </div>
        </div>

        {simulating && (
          <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" />
            </span>
            Simulating live orders from the connected channels every {SIM_INTERVAL_MS / 1000}s. This is demo data;
            real orders arrive through each channel's webhook.
          </div>
        )}

        {error ? (
          <Card className="flex flex-col items-center gap-3 border-destructive/50 p-10 text-center">
            <AlertTriangle className="h-8 w-8 text-destructive" />
            <p className="font-semibold">Couldn't load channel data</p>
            <p className="text-sm text-muted-foreground">
              {(error as Error).message}. Make sure the omnichannel migration has been applied.
            </p>
          </Card>
        ) : loading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
            <Skeleton className="h-64" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              {[
                ["Orders today", String(data.stats.orders), `${data.stats.open} open right now`],
                ["Revenue today", formatINR(data.stats.revenue), "accepted channel orders"],
                ["Fill rate", data.stats.fillRatePct === null ? "—" : `${data.stats.fillRatePct}%`, `${data.stats.rejected} rejected · ${data.stats.cancelled} cancelled`],
                ["Avg delivery", data.stats.avgDeliveryMin === null ? "—" : `${data.stats.avgDeliveryMin} min`, "order placed to delivered"],
                ["Listings in sync", `${inSyncPct}%`, `${listingTotal} listings across ${data.breakdown.length} channels`],
              ].map(([label, value, sub]) => (
                <Card key={label} className="border-border bg-card p-5">
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="text-2xl font-bold text-foreground">{value}</p>
                  <p className="text-xs text-muted-foreground">{sub}</p>
                </Card>
              ))}
            </div>

            <ChannelCards
              storeId={storeId!}
              rows={data.breakdown}
              configs={configs.data!}
              ordersToday={data.stats.byChannel}
              products={products.data!}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <OrderFeed orders={orders.data!} channels={channels.data!} />
              </div>
              <ActivityLog events={events.data ?? []} channels={channels.data!} />
            </div>

            <ListingsMatrix products={products.data!} channels={channels.data!} configs={configs.data!} listings={listings.data!} />
          </>
        )}
      </main>
      {store && channels.data && (
        <WebhookSetupDialog open={setupOpen} onOpenChange={setSetupOpen} channels={channels.data} storeCode={store.code} />
      )}
      {channels.data && (
        <ChannelCredentialsDialog open={credsOpen} onOpenChange={setCredsOpen} channels={channels.data} />
      )}
    </div>
  );
};

export default ChannelsPage;
