import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ArrowRightLeft, Network as NetworkIcon, Plus, RefreshCw, AlertTriangle, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import AppHeader from "@/components/AppHeader";
import { AddStoreDialog } from "@/components/dialogs/AddStoreDialog";
import { useToast } from "@/hooks/use-toast";
import { useCurrentStore } from "@/hooks/useStores";
import { useAuth } from "@/contexts/AuthContext";
import { useAlerts, useDailySales, useProducts, useRealtimeSync, useStoreActions } from "@/hooks/useStoreData";
import { buildProductInsights, storeDayKey } from "@/lib/forecast";
import { formatCover, formatINR } from "@/lib/metrics";
import { suggestTransfers, summarizeStores } from "@/lib/network";

const scoreClass = (s: number) =>
  s >= 85 ? "bg-success/20 text-success" : s >= 70 ? "bg-success/10 text-success" : s >= 50 ? "bg-warning/20 text-warning" : "bg-destructive/20 text-destructive";

const NetworkPage = () => {
  const { stores, setStoreId, selectStoreCode, isLoading: storesLoading } = useCurrentStore();
  const { isPicker, canAddStore } = useAuth();
  useRealtimeSync("all");
  const products = useProducts("all");
  const daily = useDailySales("all");
  const alerts = useAlerts("all");
  const { transfer } = useStoreActions();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const loading = storesLoading || products.isLoading || daily.isLoading;
  const error = products.error ?? daily.error ?? alerts.error;

  const data = useMemo(() => {
    if (!products.data || !daily.data) return null;
    const now = new Date();
    const today = storeDayKey(now);
    const summaries = summarizeStores(stores, products.data, daily.data, alerts.data ?? [], today, now);
    const insights = buildProductInsights(products.data, daily.data, today, now);
    const transfers = suggestTransfers(products.data, insights, now);
    return { summaries, transfers };
  }, [stores, products.data, daily.data, alerts.data]);

  const storeById = new Map(stores.map((s) => [s.id, s]));
  const totals = data?.summaries.reduce(
    (a, s) => ({
      units: a.units + s.metrics.unitsLast7,
      value: a.value + s.metrics.inventoryValue,
      alerts: a.alerts + s.metrics.activeAlerts,
      critical: a.critical + s.metrics.criticalAlerts,
    }),
    { units: 0, value: 0, alerts: 0, critical: 0 },
  );

  const openStore = (id: string) => {
    setStoreId(id);
    const code = storeById.get(id)?.code;
    navigate({ pathname: "/", search: code ? `?store=${code}` : "" });
  };

  const runTransfer = async (t: NonNullable<typeof data>["transfers"][number]) => {
    const id = `${t.fromProductId}-${t.toStoreId}`;
    setBusy(id);
    try {
      await transfer(t.fromProductId, t.toStoreId, t.quantity, "AI-suggested rebalancing");
      toast({
        title: "Transfer complete",
        description: `${t.quantity} × ${t.productName}: ${storeById.get(t.fromStoreId)?.code} → ${storeById.get(t.toStoreId)?.code}`,
      });
    } catch (e) {
      toast({ title: "Transfer failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="container mx-auto space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-bold text-foreground">
              <NetworkIcon className="h-6 w-6 text-primary" /> Store Network
            </h2>
            <p className="text-sm text-muted-foreground">
              Compare every dark store side by side and rebalance stock before buying more.
            </p>
          </div>
          {canAddStore && (
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="mr-1 h-4 w-4" /> Add store
            </Button>
          )}
        </div>

        {isPicker && (
          <Card className="border-amber-500/30 bg-amber-500/10 p-4 text-sm text-foreground flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500 flex-shrink-0" />
              <span>
                <strong>Warehouse Picker View:</strong> Inter-store transfers and network configuration require Store Manager or Administrator role.
              </span>
            </div>
          </Card>
        )}

        {error ? (
          <Card className="flex flex-col items-center gap-3 border-destructive/50 p-10 text-center">
            <AlertTriangle className="h-8 w-8 text-destructive" />
            <p className="font-semibold">Couldn't load network data</p>
            <p className="text-sm text-muted-foreground">{(error as Error).message}</p>
            <Button variant="outline" onClick={() => { products.refetch(); daily.refetch(); alerts.refetch(); }}>
              <RefreshCw className="mr-2 h-4 w-4" /> Retry
            </Button>
          </Card>
        ) : loading || !data || !totals ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
            </div>
            <Skeleton className="h-64" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {[
                ["Stores", stores.length.toString(), `${products.data?.length ?? 0} SKU listings`],
                ["Units sold (7 days)", totals.units.toLocaleString("en-IN"), "across all stores"],
                ["Inventory value", formatINR(totals.value), "network-wide"],
                ["Open alerts", totals.alerts.toString(), totals.critical ? `${totals.critical} critical` : "none critical"],
              ].map(([label, value, sub]) => (
                <Card key={label} className="border-border bg-card p-5">
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="text-2xl font-bold text-foreground">{value}</p>
                  <p className="text-xs text-muted-foreground">{sub}</p>
                </Card>
              ))}
            </div>

            <Card className="border-border bg-card p-6">
              <h3 className="mb-4 text-lg font-semibold text-foreground">Store comparison</h3>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Store</TableHead>
                      <TableHead>Health</TableHead>
                      <TableHead className="text-right">Units (7d)</TableHead>
                      <TableHead className="text-right">Week over week</TableHead>
                      <TableHead className="text-right">Forecast (next 7d)</TableHead>
                      <TableHead className="text-right">Inventory value</TableHead>
                      <TableHead className="text-right">Below threshold</TableHead>
                      <TableHead className="text-right">Alerts</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.summaries.map(({ store, metrics, forecastUnits }) => (
                      <TableRow key={store.id}>
                        <TableCell>
                          <div className="font-medium">{store.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {store.code}{store.city ? ` · ${store.city}` : ""}
                          </div>
                        </TableCell>
                        <TableCell>
                          {metrics.skuCount ? (
                            <Badge className={scoreClass(metrics.health.score)}>
                              {metrics.health.score} · {metrics.health.label}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">No products</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">{metrics.unitsLast7.toLocaleString("en-IN")}</TableCell>
                        <TableCell className={`text-right ${metrics.unitsWowPct === null ? "text-muted-foreground" : metrics.unitsWowPct >= 0 ? "text-success" : "text-destructive"}`}>
                          {metrics.unitsWowPct === null ? "—" : `${metrics.unitsWowPct >= 0 ? "+" : ""}${metrics.unitsWowPct}%`}
                        </TableCell>
                        <TableCell className="text-right">{forecastUnits.toLocaleString("en-IN")}</TableCell>
                        <TableCell className="text-right">{formatINR(metrics.inventoryValue)}</TableCell>
                        <TableCell className={`text-right ${metrics.belowThreshold ? "text-warning" : ""}`}>
                          {metrics.belowThreshold} / {metrics.skuCount}
                        </TableCell>
                        <TableCell className={`text-right ${metrics.criticalAlerts ? "text-destructive" : ""}`}>
                          {metrics.activeAlerts}{metrics.criticalAlerts ? ` (${metrics.criticalAlerts} critical)` : ""}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => openStore(store.id)}>
                            Open <ArrowRight className="ml-1 h-3 w-3" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>

            <Card className="border-border bg-card p-6">
              <div className="mb-4">
                <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
                  <ArrowRightLeft className="h-5 w-5 text-primary" /> AI transfer suggestions
                </h3>
                <p className="flex items-center gap-1 text-sm text-muted-foreground">
                  <Sparkles className="h-3 w-3 text-primary" />
                  Surplus in one store covers a shortage in another, with no purchase order or supplier lead time.
                  Donors keep their threshold plus about 9 days of their own demand.
                </p>
              </div>
              {data.transfers.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {stores.length < 2 ? "Add a second store to see rebalancing opportunities." : "Stock is balanced across stores. No transfers needed."}
                </p>
              ) : (
                <div className="space-y-2">
                  {data.transfers.map((t) => {
                    const id = `${t.fromProductId}-${t.toStoreId}`;
                    return (
                      <div key={id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-secondary/30 p-3">
                        <div className="min-w-[10rem] flex-1">
                          <p className="text-sm font-medium">{t.productName}</p>
                          <p className="text-xs text-muted-foreground">
                            {storeById.get(t.toStoreId)?.code} has {formatCover(t.toCoverBefore)} of cover ·{" "}
                            {storeById.get(t.fromStoreId)?.code} keeps {formatCover(t.fromCoverAfter)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <Badge variant="secondary" className="font-mono">{storeById.get(t.fromStoreId)?.code}</Badge>
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                          <Badge variant="secondary" className="font-mono">{storeById.get(t.toStoreId)?.code}</Badge>
                          <span className="w-20 text-right font-semibold">{t.quantity} units</span>
                        </div>
                        <Button
                          size="sm"
                          disabled={busy !== null || isPicker}
                          onClick={() => runTransfer(t)}
                          title={isPicker ? "Manager or Admin required" : undefined}
                        >
                          {busy === id ? "Moving…" : "Transfer"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </>
        )}
      </main>
      <AddStoreDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        existingCodes={stores.map((s) => s.code)}
        onCreated={selectStoreCode}
      />
    </div>
  );
};

export default NetworkPage;
