import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Product } from "@/hooks/useStoreData";
import { daysUntil, type ProductInsight } from "@/lib/forecast";
import { formatCover, formatINR } from "@/lib/metrics";
import { AlertTriangle, ArrowRightLeft, Calendar, Package, Pencil, ShoppingBag, TrendingUp } from "lucide-react";
import { format } from "date-fns";

interface ProductDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: Product;
  insight?: ProductInsight;
  onRestock: () => void;
  onAdjust: () => void;
  onEdit: () => void;
  onTransfer: () => void;
}

const Row = ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-4">
    <span className="flex items-center gap-1 text-sm text-muted-foreground">{label}</span>
    <span className="text-right font-semibold">{children}</span>
  </div>
);

export const ProductDetailsDialog = ({
  open, onOpenChange, product, insight, onRestock, onAdjust, onEdit, onTransfer,
}: ProductDetailsDialogProps) => {
  const [saleQty, setSaleQty] = useState("1");
  const [selling, setSelling] = useState(false);
  const { toast } = useToast();
  const { recordSale } = useStoreActions();

  useEffect(() => {
    if (open) setSaleQty("1");
  }, [open]);

  if (!product) return null;

  const expiryDays = product.expiry_date ? daysUntil(product.expiry_date) : null;
  const qty = Number(saleQty);
  const saleValid = Number.isInteger(qty) && qty > 0 && qty <= product.stock;

  const handleSale = async () => {
    if (!saleValid) return;
    setSelling(true);
    try {
      const stock = await recordSale(product.id, qty);
      toast({ title: "Sale recorded", description: `${qty} × ${product.name}. ${stock} units left.` });
    } catch (e) {
      toast({ title: "Sale failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSelling(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="w-5 h-5" />
            {product.name}
          </DialogTitle>
          <DialogDescription>
            <Badge variant="secondary">{product.category}</Badge>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <Row label="Current stock">{product.stock} units</Row>
          <Row label="Reorder threshold">{product.reorder_threshold} units</Row>
          <Row label="Price">
            <span className="text-primary">{formatINR(Number(product.price))}</span>
          </Row>
          <Row label="Stock value">{formatINR(product.stock * Number(product.price))}</Row>
          <Row label={<><TrendingUp className="h-3 w-3" /> Demand level</>}>
            <Badge
              className={
                product.demand_level === "high" ? "bg-success/20 text-success"
                  : product.demand_level === "medium" ? "bg-warning/20 text-warning"
                    : "bg-muted text-muted-foreground"
              }
            >
              {product.demand_level ?? "unknown"}
            </Badge>
          </Row>
          {insight && (
            <>
              <Row label="Sold, last 7 days">
                {insight.unitsLast7} units
                {insight.unitsPrev7 > 0 && (
                  <span className={`ml-1 text-xs ${insight.unitsLast7 >= insight.unitsPrev7 ? "text-success" : "text-destructive"}`}>
                    ({insight.unitsLast7 >= insight.unitsPrev7 ? "+" : ""}
                    {Math.round(((insight.unitsLast7 - insight.unitsPrev7) / insight.unitsPrev7) * 100)}%)
                  </span>
                )}
              </Row>
              <Row label="Forecast, next 7 days">{insight.forecast7} units</Row>
              <Row label="Days of cover">{formatCover(insight.daysOfCover)}</Row>
            </>
          )}
          {product.expiry_date && (
            <Row label={<><Calendar className="h-3 w-3" /> Expiry date</>}>
              <p>{format(new Date(product.expiry_date), "MMM dd, yyyy")}</p>
              {expiryDays !== null && expiryDays <= 7 && (
                <p className="flex items-center justify-end gap-1 text-xs text-warning">
                  <AlertTriangle className="h-3 w-3" />
                  {expiryDays < 0 ? "Expired" : `${expiryDays} day(s) left`}
                </p>
              )}
            </Row>
          )}

          {insight && insight.suggestedOrderQty > 0 && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs">
              <p className="font-medium text-warning">AI recommendation: order {insight.suggestedOrderQty} units</p>
              <p className="mt-1 text-muted-foreground">
                That restores the threshold and covers the supplier lead time plus about a week of forecast demand.
              </p>
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-border pt-3">
            <ShoppingBag className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Record sale</span>
            <Input
              type="number"
              min={1}
              step={1}
              value={saleQty}
              onChange={(e) => setSaleQty(e.target.value)}
              className="ml-auto h-8 w-20"
              aria-label="Units sold"
            />
            <Button size="sm" variant="secondary" disabled={!saleValid || selling} onClick={handleSale}>
              {selling ? "..." : "Sell"}
            </Button>
          </div>
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:gap-2">
          <Button variant="outline" onClick={onEdit}>
            <Pencil className="mr-1 h-4 w-4" /> Edit
          </Button>
          <Button variant="outline" onClick={onAdjust}>Adjust</Button>
          <Button variant="outline" onClick={onTransfer}>
            <ArrowRightLeft className="mr-1 h-4 w-4" /> Transfer
          </Button>
          <Button onClick={onRestock}>Restock</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
