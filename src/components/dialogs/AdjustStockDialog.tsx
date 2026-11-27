import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Product } from "@/hooks/useStoreData";
import { TrendingUp } from "lucide-react";

interface AdjustStockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: Product;
}

export const AdjustStockDialog = ({ open, onOpenChange, product }: AdjustStockDialogProps) => {
  const [adjustment, setAdjustment] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { adjust } = useStoreActions();

  useEffect(() => {
    if (open) {
      setAdjustment("");
      setNotes("");
    }
  }, [open]);

  const current = product?.stock ?? 0;
  const delta = Number(adjustment);
  const isInt = adjustment.trim() !== "" && Number.isInteger(delta) && delta !== 0;
  const newStock = current + (isInt ? delta : 0);
  const valid = isInt && newStock >= 0 && Math.abs(delta) <= 100000;

  const handleAdjust = async () => {
    if (!product || !valid) return;
    setLoading(true);
    try {
      const stock = await adjust(product.id, delta, notes.trim() || undefined);
      toast({ title: "Stock adjusted", description: `${product.name} is now at ${stock} units.` });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Adjustment failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5" />
            Adjust Stock
          </DialogTitle>
          <DialogDescription>
            Correct the count for {product?.name} (cycle count, damage, a demand top-up). Current: {current} units
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="adjustment">Adjustment (use - for a decrease)</Label>
            <Input
              id="adjustment"
              type="number"
              step={1}
              placeholder="e.g. 20 or -10"
              value={adjustment}
              onChange={(e) => setAdjustment(e.target.value)}
            />
            {adjustment && (
              <p className={`text-xs ${valid ? "text-muted-foreground" : "text-destructive"}`}>
                {!isInt
                  ? "Enter a non-zero whole number."
                  : newStock < 0
                    ? `That would leave ${newStock} units. Stock can't go below 0.`
                    : `New stock will be ${newStock} units.`}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Reason (optional)</Label>
            <Textarea
              id="notes"
              maxLength={500}
              placeholder="e.g. Weekly cycle count, 3 damaged packs"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleAdjust} disabled={loading || !valid || !product}>
            {loading ? "Adjusting..." : "Confirm Adjustment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
