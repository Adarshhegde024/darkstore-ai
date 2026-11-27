import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Package, TrendingUp, AlertTriangle, CheckCircle2, Plus, Search } from "lucide-react";
import type { Product } from "@/hooks/useStoreData";
import { getStockStatus, type ProductInsight, type StockStatus } from "@/lib/forecast";
import { formatCover, formatINR } from "@/lib/metrics";
import { useStoreDialogs } from "./dialogs/StoreDialogsProvider";
import { useAuth } from "@/contexts/AuthContext";

const statusColor: Record<StockStatus, string> = {
  healthy: "bg-success/20 text-success border-success/30",
  low: "bg-warning/20 text-warning border-warning/30",
  critical: "bg-destructive/20 text-destructive border-destructive/30",
  expiring: "bg-warning/20 text-warning border-warning/30",
  expired: "bg-destructive/20 text-destructive border-destructive/30",
};

const statusOrder: Record<StockStatus, number> = { critical: 0, expired: 1, low: 2, expiring: 3, healthy: 4 };

function advice(status: StockStatus, ins?: ProductInsight): string | null {
  switch (status) {
    case "critical":
      return `Restock immediately${ins?.suggestedOrderQty ? `: order ${ins.suggestedOrderQty} units` : ""}`;
    case "low":
      return `Restock within 24 hours${ins?.suggestedOrderQty ? `: order ${ins.suggestedOrderQty} units` : ""}`;
    case "expired":
      return "Expired. Remove from shelf and write off";
    case "expiring":
      return "Expiring soon. Consider a promotion";
    default:
      return ins && Number.isFinite(ins.daysOfCover) && ins.daysOfCover < 3
        ? `Only ${formatCover(ins.daysOfCover)} of cover. Plan a reorder`
        : null;
  }
}

interface Props {
  products: Product[];
  insights: Map<string, ProductInsight>;
}

const InventoryGrid = ({ products, insights }: Props) => {
  const { openDetails, openProductForm } = useStoreDialogs();
  const { canCreatePO } = useAuth();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<"all" | "attention" | StockStatus>("all");

  const categories = useMemo(() => [...new Set(products.map((p) => p.category))].sort(), [products]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .map((p) => ({ p, status: getStockStatus(p), ins: insights.get(p.id) }))
      .filter(({ p }) => !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
      .filter(({ p }) => category === "all" || p.category === category)
      .filter(({ status: s }) => status === "all" || (status === "attention" ? s !== "healthy" : s === status))
      .sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || a.p.name.localeCompare(b.p.name));
  }, [products, insights, query, category, status]);

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Package className="h-5 w-5 text-primary" />
            Live Inventory Status
          </h3>
          <p className="text-sm text-muted-foreground">Real-time stock tracking across {products.length} SKUs</p>
        </div>
        {canCreatePO && (
          <Button size="sm" onClick={() => openProductForm()}>
            <Plus className="mr-1 h-4 w-4" /> Add product
          </Button>
        )}
      </div>

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products or categories"
            className="bg-secondary pl-9"
            aria-label="Search inventory"
          />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="sm:w-40" aria-label="Filter by category"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger className="sm:w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="attention">Needs attention</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="expired">Expired</SelectItem>
            <SelectItem value="expiring">Expiring</SelectItem>
            <SelectItem value="healthy">Healthy</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {products.length === 0 ? "No products yet. Add your first SKU." : "No products match these filters."}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {rows.map(({ p: item, status: s, ins }) => {
            const tip = advice(s, ins);
            return (
              <button
                type="button"
                key={item.id}
                onClick={() => openDetails(item.id)}
                className="rounded-lg border border-border bg-secondary/30 p-4 text-left transition-colors hover:bg-secondary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="mb-2 flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <h4 className="truncate text-sm font-semibold text-foreground">{item.name}</h4>
                    <p className="text-xs text-muted-foreground">{item.category}</p>
                  </div>
                  <Badge className={statusColor[s]}>
                    {s === "healthy" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                    <span className="ml-1 capitalize">{s}</span>
                  </Badge>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Stock</p>
                    <p className="text-sm font-bold text-foreground">{item.stock}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Demand</p>
                    <div className="flex items-center gap-1">
                      {item.demand_level === "high" && <TrendingUp className="h-3 w-3 text-success" />}
                      <p className="text-sm font-semibold capitalize text-foreground">{item.demand_level ?? "—"}</p>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Cover</p>
                    <p className="text-sm font-semibold text-foreground">
                      {ins && Number.isFinite(ins.daysOfCover) ? `${ins.daysOfCover.toFixed(1)}d` : "—"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Price</p>
                    <p className="text-sm font-bold text-primary">{formatINR(Number(item.price))}</p>
                  </div>
                </div>

                {tip && (
                  <div className={`mt-3 rounded border p-2 ${s === "critical" || s === "expired" ? "border-destructive/30 bg-destructive/10" : "border-warning/30 bg-warning/10"}`}>
                    <p className={`text-xs ${s === "critical" || s === "expired" ? "text-destructive" : "text-warning"}`}>
                      AI Recommendation: {tip}
                    </p>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
};

export default InventoryGrid;
