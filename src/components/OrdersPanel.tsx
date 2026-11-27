import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Truck, PackageCheck, X, ShoppingCart } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Order } from "@/hooks/useStoreData";
import { useStoreDialogs } from "./dialogs/StoreDialogsProvider";
import { useAuth } from "@/contexts/AuthContext";
import { SupplierDirectoryDialog } from "./suppliers/SupplierDirectoryDialog";

const OrdersPanel = ({ orders }: { orders: Order[] }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [suppliersOpen, setSuppliersOpen] = useState(false);
  const { toast } = useToast();
  const { receiveOrder, cancelOrder } = useStoreActions();
  const { openGenerateOrder } = useStoreDialogs();
  const { canCreatePO } = useAuth();

  const open = orders.filter((o) => o.status === "pending" || o.status === "processing");
  const recent = orders.filter((o) => o.status === "completed").slice(0, 3);

  const run = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(id);
    try {
      await fn();
      toast({ title: ok });
    } catch (e) {
      toast({ title: "Action failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Truck className="h-5 w-5 text-primary" />
            Purchase Orders
          </h3>
          <p className="text-sm text-muted-foreground">{open.length} open · receive to add stock</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setSuppliersOpen(true)} title="View Vendors & MOQs">
            <Truck className="mr-1 h-3.5 w-3.5 text-primary" /> Vendors
          </Button>
          {canCreatePO && (
            <Button size="sm" variant="outline" onClick={() => openGenerateOrder()}>
              <ShoppingCart className="mr-1 h-4 w-4" /> New
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {open.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No open purchase orders</p>}
        {open.map((o) => (
          <div key={o.id} className="flex items-center gap-3 rounded-lg border border-border bg-secondary/30 p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{o.products?.name ?? "Unknown product"}</p>
              <p className="text-xs text-muted-foreground">
                {o.quantity} units · {o.created_at && formatDistanceToNow(new Date(o.created_at), { addSuffix: true })}
              </p>
            </div>
            <Button
              size="sm"
              disabled={busy === o.id}
              onClick={() => run(o.id, () => receiveOrder(o.id), `Received ${o.quantity} × ${o.products?.name ?? "item"}`)}
            >
              <PackageCheck className="mr-1 h-4 w-4" /> Receive
            </Button>
            {canCreatePO && (
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                aria-label="Cancel order"
                disabled={busy === o.id}
                onClick={() => run(o.id, () => cancelOrder(o.id), "Order cancelled")}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
      </div>

      {recent.length > 0 && (
        <div className="mt-4 space-y-1 border-t border-border pt-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Recent stock movements</p>
          {recent.map((o) => (
            <div key={o.id} className="flex items-center justify-between text-xs">
              <span className="truncate text-muted-foreground">{o.products?.name}</span>
              <Badge variant="secondary" className="ml-2 capitalize">{o.order_type} · {o.quantity}</Badge>
            </div>
          ))}
        </div>
      )}
      <SupplierDirectoryDialog open={suppliersOpen} onOpenChange={setSuppliersOpen} />
    </Card>
  );
};

export default OrdersPanel;
