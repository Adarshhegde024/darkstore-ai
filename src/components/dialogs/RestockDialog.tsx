import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Product } from "@/hooks/useStoreData";
import type { ProductInsight } from "@/lib/forecast";
import { formatCover } from "@/lib/metrics";
import { Package, Sparkles } from "lucide-react";

interface RestockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: Product;
  insight?: ProductInsight;
}

export const RestockDialog = ({ open, onOpenChange, product, insight }: RestockDialogProps) => {
  const [quantity, setQuantity] = useState("");
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { restock } = useStoreActions();
  const suggested = insight?.suggestedOrderQty ?? 0;

  useEffect(() => {
    if (open) setQuantity(suggested > 0 ? String(suggested) : "");
  }, [open, suggested]);

  const qty = Number(quantity);
  const valid = Number.isInteger(qty) && qty > 0 && qty <= 100000;

  const handleRestock = async () => {
    if (!product || !valid) return;
    setLoading(true);
    try {
      const newStock = await restock(product.id, qty);
      toast({ title: "Restocked", description: `Added ${qty} units of ${product.name} (now ${newStock}).` });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Restock failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="w-5 h-5" />
            Restock {product?.name}
          </DialogTitle>
          <DialogDescription>
            Current stock: {product?.stock ?? 0} units · threshold {product?.reorder_threshold ?? 0}
            {insight && ` · ${formatCover(insight.daysOfCover)} of cover`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {suggested > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/10 p-3 text-xs">
              <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
              <span>
                AI suggests <strong>{suggested} units</strong>, based on {insight?.avgDaily.toFixed(1)} units/day
                over the last 14 days. That covers lead time plus a week of demand.
              </span>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="restock-qty">Quantity to add</Label>
            <Input
              id="restock-qty"
              type="number"
              min={1}
              step={1}
              placeholder="Enter quantity"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRestock()}
            />
            {quantity && !valid && <p className="text-xs text-destructive">Enter a whole number between 1 and 100,000.</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleRestock} disabled={loading || !valid || !product}>
            {loading ? "Restocking..." : "Confirm Restock"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
