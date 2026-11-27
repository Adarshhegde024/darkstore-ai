import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Product } from "@/hooks/useStoreData";
import { PackagePlus } from "lucide-react";

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing; absent when adding a new SKU. */
  product?: Product;
  categories: string[];
  /** Store a new product is created in. */
  storeId: string;
}

const empty = { name: "", category: "", price: "", reorder_threshold: "20", expiry_date: "", initial_stock: "0" };

export const ProductFormDialog = ({ open, onOpenChange, product, categories, storeId }: ProductFormDialogProps) => {
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { saveProduct } = useStoreActions();
  const editing = Boolean(product);

  useEffect(() => {
    if (!open) return;
    setForm(
      product
        ? {
            name: product.name,
            category: product.category,
            price: String(product.price),
            reorder_threshold: String(product.reorder_threshold),
            expiry_date: product.expiry_date ? product.expiry_date.slice(0, 10) : "",
            initial_stock: String(product.stock),
          }
        : empty,
    );
    // Reset only when opening or switching product, not on every live refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id]);

  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const price = Number(form.price);
  const threshold = Number(form.reorder_threshold);
  const initial = Number(form.initial_stock);
  const errors = {
    name: !form.name.trim() ? "Required" : form.name.length > 120 ? "Max 120 characters" : "",
    category: !form.category.trim() ? "Required" : form.category.length > 60 ? "Max 60 characters" : "",
    price: form.price === "" || !(price >= 0) ? "Enter a price of 0 or more" : "",
    reorder_threshold: !Number.isInteger(threshold) || threshold < 0 ? "Whole number, 0 or more" : "",
    initial_stock: !editing && (!Number.isInteger(initial) || initial < 0) ? "Whole number, 0 or more" : "",
  };
  const valid = Object.values(errors).every((e) => !e);

  const handleSave = async () => {
    if (!valid) return;
    setLoading(true);
    try {
      await saveProduct({
        id: product?.id,
        store_id: storeId,
        name: form.name.trim(),
        category: form.category.trim(),
        price,
        reorder_threshold: threshold,
        // Store expiry as end of day in IST.
        expiry_date: form.expiry_date ? new Date(`${form.expiry_date}T23:59:59+05:30`).toISOString() : null,
        initial_stock: editing ? undefined : initial,
      });
      toast({ title: editing ? "Product updated" : "Product added", description: form.name.trim() });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Couldn't save product", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const field = (k: keyof typeof empty, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`pf-${k}`}>{label}</Label>
      <Input id={`pf-${k}`} value={form[k]} onChange={set(k)} {...props} />
      {form[k] !== empty[k] && errors[k as keyof typeof errors] && (
        <p className="text-xs text-destructive">{errors[k as keyof typeof errors]}</p>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5" />
            {editing ? `Edit ${product?.name}` : "Add product"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "To change stock, use Restock or Adjust so every movement is logged."
              : "Add a new SKU to the store catalogue."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 py-2">
          <div className="col-span-2">{field("name", "Name", { placeholder: "e.g. Maggi Noodles 70g", maxLength: 120 })}</div>
          <div className="col-span-2">
            {field("category", "Category", { list: "pf-categories", placeholder: "e.g. Snacks", maxLength: 60 })}
            <datalist id="pf-categories">
              {categories.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          {field("price", "Price (₹)", { type: "number", min: 0, step: "0.01" })}
          {field("reorder_threshold", "Reorder threshold", { type: "number", min: 0, step: 1 })}
          {!editing && field("initial_stock", "Opening stock", { type: "number", min: 0, step: 1 })}
          {field("expiry_date", "Expiry date (optional)", { type: "date" })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSave} disabled={loading || !valid}>
            {loading ? "Saving..." : editing ? "Save changes" : "Add product"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
