import { type ReactNode } from "react";
import { Sparkles, TrendingUp, TrendingDown, Package, AlertTriangle, IndianRupee, RefreshCw, MapPin } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import heroBanner from "@/assets/hero-banner.jpg";
import StoreHealthCard from "@/components/StoreHealthCard";
import InventoryGrid from "@/components/InventoryGrid";
import DemandForecast from "@/components/DemandForecast";
import AppHeader from "@/components/AppHeader";
import QuickActions from "@/components/QuickActions";
import OrdersPanel from "@/components/OrdersPanel";
import { ChannelMixCard } from "@/components/channels/ChannelMixCard";
import { StoreDialogsProvider } from "@/components/dialogs/StoreDialogsProvider";
import { useRealtimeSync, useStoreAnalytics } from "@/hooks/useStoreData";
import { formatINR } from "@/lib/metrics";
import { useCurrentStore } from "@/hooks/useStores";

interface StatProps {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  icon: ReactNode;
  className?: string;
}

const Stat = ({ label, value, sub, icon, className = "" }: StatProps) => (
  <Card className={`border-border bg-card p-6 transition-shadow ${className}`}>
    <div className="flex items-start justify-between">
      <div>
        <p className="mb-1 text-sm text-muted-foreground">{label}</p>
        <p className="text-3xl font-bold text-foreground">{value}</p>
        <div className="mt-1 text-xs">{sub}</div>
      </div>
      {icon}
    </div>
  </Card>
);

const Index = () => {
  const { store, storeId, error: storesError, isLoading: storesLoading, stores } = useCurrentStore();
  useRealtimeSync(storeId);
  const analytics = useStoreAnalytics(storeId);
  const { products, alerts, orders, insights, forecast, metrics, refetch } = analytics;
  const error = storesError ?? analytics.error;
  const noStores = !storesLoading && !storesError && stores.length === 0;
  const isLoading = !noStores && analytics.isLoading;

  const wow = metrics?.unitsWowPct ?? null;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 opacity-30">
          <img src={heroBanner} alt="" className="h-full w-full object-cover" />
        </div>
        <div className="container relative mx-auto px-4 py-16 text-center">
          <Badge className="mb-4 border-primary/30 bg-primary/20 text-primary">
            <Sparkles className="mr-1 h-3 w-3" />
            Powered by AI
          </Badge>
          <h2 className="mb-4 bg-gradient-to-r from-foreground to-primary bg-clip-text text-4xl font-bold text-transparent md:text-5xl">
            Solving the Dark Store Dilemma
          </h2>
          <p className="mx-auto max-w-2xl text-xl text-muted-foreground">
            Zero missed orders. Zero wastage. Powered by predictive AI that thinks ahead.
          </p>
          {store && (
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-background/60 px-3 py-1 text-sm text-foreground">
              <MapPin className="h-3.5 w-3.5 text-primary" />
              <span className="font-mono text-xs text-muted-foreground">{store.code}</span> {store.name}
              {store.city && <span className="text-muted-foreground">· {store.city}</span>}
            </p>
          )}
        </div>
      </section>

      <main className="container mx-auto space-y-6 px-4 py-8">
        {noStores ? (
          <Card className="p-10 text-center text-muted-foreground">
            No stores yet. Use the store menu in the header to add your first store.
          </Card>
        ) : error ? (
          <Card className="flex flex-col items-center gap-3 border-destructive/50 p-10 text-center">
            <AlertTriangle className="h-8 w-8 text-destructive" />
            <p className="font-semibold">Couldn't load store data</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {(error as Error).message || "Check your Supabase connection and that the latest migrations have been applied."}
            </p>
            <Button variant="outline" onClick={() => refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" /> Retry
            </Button>
          </Card>
        ) : isLoading || !metrics || !forecast ? (
          <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Skeleton className="h-96 lg:col-span-2" />
              <Skeleton className="h-96" />
            </div>
          </div>
        ) : (
          <StoreDialogsProvider storeId={storeId!} products={products} insights={insights} alerts={alerts} orders={orders}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Stat
                label="Units Sold (7 days)"
                value={metrics.unitsLast7.toLocaleString("en-IN")}
                className="hover:shadow-glow-success"
                sub={
                  wow === null ? (
                    <span className="text-muted-foreground">No prior week to compare</span>
                  ) : (
                    <span className={`flex items-center gap-1 ${wow >= 0 ? "text-success" : "text-destructive"}`}>
                      {wow >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                      {wow >= 0 ? "+" : ""}{wow}% vs last week
                    </span>
                  )
                }
                icon={<div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/20"><Package className="h-6 w-6 text-success" /></div>}
              />
              <Stat
                label="Inventory Value"
                value={formatINR(metrics.inventoryValue)}
                className="hover:shadow-glow-ai"
                sub={<span className="text-primary">{formatINR(metrics.revenueLast7)} revenue in 7 days</span>}
                icon={<div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/20 shadow-glow-ai"><IndianRupee className="h-6 w-6 text-primary" /></div>}
              />
              <Stat
                label="Active SKUs"
                value={metrics.skuCount.toLocaleString("en-IN")}
                sub={
                  <span className={metrics.belowThreshold ? "text-warning" : "text-muted-foreground"}>
                    {metrics.belowThreshold} below threshold{metrics.stockouts ? ` · ${metrics.stockouts} out of stock` : ""}
                  </span>
                }
                icon={<div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted"><Package className="h-6 w-6 text-foreground" /></div>}
              />
              <Stat
                label="Alerts"
                value={metrics.activeAlerts}
                className={metrics.activeAlerts ? "border-warning/50 hover:shadow-lg" : ""}
                sub={
                  <span className={`flex items-center gap-1 ${metrics.criticalAlerts ? "text-destructive" : metrics.activeAlerts ? "text-warning" : "text-success"}`}>
                    <AlertTriangle className="h-3 w-3" />
                    {metrics.criticalAlerts ? `${metrics.criticalAlerts} critical` : metrics.activeAlerts ? "Needs attention" : "All clear"}
                  </span>
                }
                icon={<div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/20"><AlertTriangle className="h-6 w-6 text-warning" /></div>}
              />
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                <StoreHealthCard metrics={metrics} forecast={forecast} />
                <DemandForecast forecast={forecast} />
                <InventoryGrid products={products} insights={insights} />
              </div>
              <div className="space-y-6">
                <QuickActions alerts={alerts} />
                <ChannelMixCard storeId={storeId!} />
                <OrdersPanel orders={orders} />
              </div>
            </div>
          </StoreDialogsProvider>
        )}
      </main>
    </div>
  );
};

export default Index;
