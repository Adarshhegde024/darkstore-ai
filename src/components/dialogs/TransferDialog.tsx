import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { queryKeys, useStoreActions, type Product } from "@/hooks/useStoreData";
import { useCurrentStore } from "@/hooks/useStores";
import type { ProductInsight } from "@/lib/forecast";
import { retainLevel } from "@/lib/network";
import { ArrowRightLeft } from "lucide-react";

interface TransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: Product;
  insight?: ProductInsight;
}

/** Escape LIKE wildcards so a product name matches literally (case-insensitive). */
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const TransferDialog = ({ open, onOpenChange, product, insight }: TransferDialogProps) => {
  const { stores } = useCurrentStore();
  const [toStoreId, setToStoreId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { transfer } = useStoreActions();

  const others = stores.filter((s) => s.id !== product?.store_id);

  // The same SKU in other stores (matched by name).
  const { data: siblings = [] } = useQuery({
    queryKey: [...queryKeys.products, "siblings", product?.name],
    enabled: open && Boolean(product),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, store_id, stock, reorder_threshold")
        .ilike("name", likeLiteral(product!.name));
      if (error) throw error;
      return data ?? [];
    },
  });
  const atStore = useMemo(() => new Map(siblings.map((s) => [s.store_id, s])), [siblings]);

  const surplus = product ? Math.max(0, product.stock - retainLevel(product, insight?.avgDaily ?? 0)) : 0;

  // Default to the store that needs it most, prefilled with what it needs (capped at our surplus).
  useEffect(() => {
    if (!open || !product) return;
    const ranked = [...others].sort((a, b) => {
      const sa = atStore.get(a.id);
      const sb = atStore.get(b.id);
      const ra = sa ? sa.stock / Math.max(1, sa.reorder_threshold) : 0;
      const rb = sb ? sb.stock / Math.max(1, sb.reorder_threshold) : 0;
      return ra - rb;
    });
    const dest = ranked[0];
    if (!dest) return;
    setToStoreId(dest.id);
    const d = atStore.get(dest.id);
    const need = d ? Math.max(0, d.reorder_threshold * 2 - d.stock) : product.reorder_threshold * 2;
    const q = Math.min(need, surplus);
    setQuantity(q > 0 ? String(q) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id, siblings]);

  const qty = Number(quantity);
  const valid = Boolean(product && toStoreId) && Number.isInteger(qty) && qty > 0 && qty <= (product?.stock ?? 0);
  const dest = atStore.get(toStoreId);
  const destStore = stores.find((s) => s.id === toStoreId);

  const handleTransfer = async () => {
    if (!product || !valid) return;
    setLoading(true);
    try {
      const r = await transfer(product.id, toStoreId, qty);
      toast({
        title: "Transfer complete",
        description: `${qty} × ${product.name} sent to ${destStore?.code}. Here: ${r.from_stock}, there: ${r.to_stock}.`,
      });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Transfer failed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRightLeft className="h-5 w-5" /> Transfer {product?.name}
          </DialogTitle>
          <DialogDescription>
            Send stock to another store. Here: {product?.stock ?? 0} units · spare above this store's own needs: {surplus}
          </DialogDescription>
        </DialogHeader>
        {others.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Add another store to enable transfers.</p>
        ) : (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Destination store</Label>
              <Select value={toStoreId} onValueChange={setToStoreId}>
                <SelectTrigger aria-label="Destination store"><SelectValue placeholder="Choose a store" /></SelectTrigger>
                <SelectContent>
                  {others.map((s) => {
                    const sib = atStore.get(s.id);
                    return (
                      <SelectItem key={s.id} value={s.id}>
                        {s.code} {s.name} ·{" "}
                        {sib ? `${sib.stock} in stock (threshold ${sib.reorder_threshold})` : "not stocked yet"}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              {destStore && !dest && (
                <p className="text-xs text-muted-foreground">{product?.name} will be added to {destStore.code}'s catalogue.</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-qty">Quantity</Label>
              <Input
                id="transfer-qty"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
              {quantity && !valid && (
                <p className="text-xs text-destructive">Enter a whole number from 1 to {product?.stock ?? 0}.</p>
              )}
              {valid && qty > surplus && (
                <p className="text-xs text-warning">
                  This dips into stock this store needs for the next {surplus === 0 ? "few" : ""} days and may trigger a low-stock alert here.
                </p>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleTransfer} disabled={loading || !valid}>{loading ? "Transferring..." : "Transfer"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
