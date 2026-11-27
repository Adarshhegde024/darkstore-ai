import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions } from "@/hooks/useStoreData";
import { Store as StoreIcon } from "lucide-react";

interface AddStoreDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingCodes: string[];
  /** Called with the new store's code. */
  onCreated?: (code: string) => void;
}

export const AddStoreDialog = ({ open, onOpenChange, existingCodes, onCreated }: AddStoreDialogProps) => {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { createStore } = useStoreActions();

  useEffect(() => {
    if (!open) return;
    const next = `DS-${String(existingCodes.length + 1).padStart(2, "0")}`;
    setCode(existingCodes.includes(next) ? "" : next);
    setName("");
    setCity("");
  }, [open, existingCodes]);

  const normalized = code.trim().toUpperCase();
  const codeError = !/^[A-Z0-9-]{2,16}$/.test(normalized)
    ? "2–16 letters, digits or dashes"
    : existingCodes.includes(normalized)
      ? "Already in use"
      : "";
  const nameError = !name.trim() ? "Required" : "";
  const valid = !codeError && !nameError;

  const handleCreate = async () => {
    if (!valid) return;
    setLoading(true);
    try {
      await createStore(normalized, name.trim(), city.trim() || undefined);
      toast({ title: "Store created", description: `${normalized}: ${name.trim()}. Add products or transfer stock to get it started.` });
      onOpenChange(false);
      onCreated?.(normalized);
    } catch (e) {
      toast({ title: "Couldn't create store", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <StoreIcon className="h-5 w-5" /> Add store
          </DialogTitle>
          <DialogDescription>Add a new dark store to your network.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-1">
            <Label htmlFor="store-code">Store code</Label>
            <Input id="store-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="DS-03" maxLength={16} />
            {code && codeError && <p className="text-xs text-destructive">{codeError}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="store-name">Name</Label>
            <Input id="store-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="HSR Layout Dark Store" maxLength={80} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="store-city">City (optional)</Label>
            <Input id="store-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bengaluru" maxLength={60} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleCreate} disabled={loading || !valid}>{loading ? "Creating..." : "Create store"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
