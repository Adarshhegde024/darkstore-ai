import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Order, type Product } from "@/hooks/useStoreData";
import { LEAD_TIME_DAYS, type ProductInsight } from "@/lib/forecast";
import { formatCover, formatINR } from "@/lib/metrics";
import { ShoppingCart, Sparkles } from "lucide-react";

interface GenerateOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  insights: Map<string, ProductInsight>;
  orders: Order[];
  /** Product ids to tick by default (e.g. the one an alert was raised for). */
  preselect?: string[];
}

export const GenerateOrderDialog = ({ open, onOpenChange, products, insights, orders, preselect }: GenerateOrderDialogProps) => {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [qty, setQty] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { createPurchaseOrders } = useStoreActions();

  // Candidates: below threshold, or running out before a new order could land,
  // and not already on an open purchase order.
  const candidates = useMemo(() => {
    const onOrder = new Set(
      orders.filter((o) => o.status === "pending" || o.status === "processing").map((o) => o.product_id),
    );
    return products
      .filter((p) => !onOrder.has(p.id))
      .filter((p) => {
        const ins = insights.get(p.id);
        return p.stock < p.reorder_threshold || (ins && ins.daysOfCover <= LEAD_TIME_DAYS + 1);
      })
      .filter((p) => (insights.get(p.id)?.suggestedOrderQty ?? 0) > 0)
      .sort((a, b) => (insights.get(a.id)?.daysOfCover ?? 0) - (insights.get(b.id)?.daysOfCover ?? 0));
  }, [products, insights, orders]);

  useEffect(() => {
    if (!open) return;
    const ids = preselect?.length ? preselect.filter((id) => candidates.some((c) => c.id === id)) : [];
    setSelected(new Set(ids.length ? ids : candidates.map((c) => c.id)));
    setQty(Object.fromEntries(candidates.map((c) => [c.id, String(insights.get(c.id)?.suggestedOrderQty ?? 0)])));
    // Only reset when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const lines = candidates
    .filter((p) => selected.has(p.id))
    .map((p) => ({ product: p, quantity: Number(qty[p.id]) }));
  const valid = lines.length > 0 && lines.every((l) => Number.isInteger(l.quantity) && l.quantity > 0 && l.quantity <= 100000);
  const total = lines.reduce((a, l) => a + (valid ? l.quantity * Number(l.product.price) : 0), 0);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleGenerate = async () => {
    if (!valid) return;
    setLoading(true);
    try {
      const count = await createPurchaseOrders(lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity })));
      toast({ title: "Purchase orders created", description: `${count} order(s) are pending. Mark them received when they arrive.` });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Couldn't create orders", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShoppingCart className="w-5 h-5" />
            Generate Purchase Orders
          </DialogTitle>
          <DialogDescription className="flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-primary" />
            Quantities are AI-suggested from recent demand. Edit any line before confirming.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-96 space-y-2 overflow-y-auto py-2">
          {candidates.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Nothing needs ordering right now. Every SKU is above threshold or already on order.
            </p>
          ) : (
            candidates.map((p) => {
              const ins = insights.get(p.id);
              return (
                <div key={p.id} className="flex items-center gap-3 rounded-lg border bg-secondary/30 p-3">
                  <Checkbox checked={selected.has(p.id)} onCheckedChange={() => toggle(p.id)} aria-label={`Include ${p.name}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Stock {p.stock} / {p.reorder_threshold} · {ins ? formatCover(ins.daysOfCover) : "—"} cover
                    </p>
                  </div>
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    className="h-8 w-20"
                    value={qty[p.id] ?? ""}
                    onChange={(e) => setQty((q) => ({ ...q, [p.id]: e.target.value }))}
                    disabled={!selected.has(p.id)}
                    aria-label={`Quantity for ${p.name}`}
                  />
                </div>
              );
            })
          )}
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">{lines.length > 0 && valid && `Est. cost ${formatINR(total)}`}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={handleGenerate} disabled={loading || !valid}>
              {loading ? "Creating..." : `Create ${lines.length} Order${lines.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
