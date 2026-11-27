import { useState, useMemo } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Truck, Plus, Search, Mail, Phone, Clock, Layers, CheckCircle2, Loader2, Store } from "lucide-react";
import { useSuppliers, useSupplierActions, type Supplier } from "@/hooks/useSuppliers";
import { useToast } from "@/hooks/use-toast";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SupplierDirectoryDialog({ open, onOpenChange }: Props) {
  const { data: suppliers = [], isLoading } = useSuppliers();
  const { saveSupplier } = useSupplierActions();
  const { toast } = useToast();

  const [tab, setTab] = useState<"directory" | "add">("directory");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Form states
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState("Dairy");
  const [leadTime, setLeadTime] = useState("2");
  const [moq, setMoq] = useState("15");
  const [minOrderValue, setMinOrderValue] = useState("1000");
  const [paymentTerms, setPaymentTerms] = useState("Net 15");
  const [contactPerson, setContactPerson] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  const categories = useMemo(() => ["all", ...new Set(suppliers.map((s) => s.category))], [suppliers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter((s) => {
      const matchQ = !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.category.toLowerCase().includes(q);
      const matchCat = categoryFilter === "all" || s.category.toLowerCase() === categoryFilter.toLowerCase();
      return matchQ && matchCat;
    });
  }, [suppliers, search, categoryFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    try {
      await saveSupplier({
        name: name.trim(),
        code: code.trim() || undefined,
        category: category.trim(),
        lead_time_days: Number(leadTime) || 2,
        min_order_qty: Number(moq) || 10,
        min_order_value: Number(minOrderValue) || 0,
        payment_terms: paymentTerms.trim(),
        contact_person: contactPerson.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
      });

      toast({
        title: "Supplier added to directory",
        description: `${name} registered with ${leadTime}-day lead time and MOQ of ${moq} units.`,
      });

      // Reset form
      setName("");
      setCode("");
      setContactPerson("");
      setEmail("");
      setPhone("");
      setTab("directory");
    } catch (err) {
      toast({
        title: "Couldn't save supplier",
        description: (err as Error).message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between pr-6">
            <span className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" /> Supplier & Vendor Directory
            </span>
            <Badge variant="secondary" className="font-mono text-xs">
              {suppliers.length} Active Vendors
            </Badge>
          </DialogTitle>
          <DialogDescription>
            External suppliers, guaranteed delivery lead times, and Minimum Order Quantities (MOQs) for purchase orders.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as "directory" | "add")} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b pb-2">
            <TabsList>
              <TabsTrigger value="directory">All Suppliers ({suppliers.length})</TabsTrigger>
              <TabsTrigger value="add">
                <Plus className="mr-1 h-3.5 w-3.5" /> Register Supplier
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="directory" className="flex-1 overflow-hidden flex flex-col gap-3 pt-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search suppliers by name, code, category..."
                  className="pl-9 bg-secondary/50"
                />
              </div>
              <div className="flex gap-1 overflow-x-auto py-1">
                {categories.map((c) => (
                  <Button
                    key={c}
                    variant={categoryFilter === c ? "default" : "outline"}
                    size="sm"
                    className="capitalize text-xs h-9"
                    onClick={() => setCategoryFilter(c)}
                  >
                    {c}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {filtered.length === 0 ? (
                <div className="py-12 text-center text-muted-foreground">
                  <p>No suppliers matched your search criteria.</p>
                </div>
              ) : (
                filtered.map((s) => (
                  <Card key={s.id} className="p-3.5 border-border hover:border-primary/50 transition-colors bg-card">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-semibold text-sm text-foreground">{s.name}</h4>
                          <span className="font-mono text-xs text-muted-foreground">[{s.code}]</span>
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-primary/30 text-primary">
                            {s.category}
                          </Badge>
                        </div>
                        {s.contact_person && (
                          <p className="text-xs text-muted-foreground mt-0.5">Contact: {s.contact_person}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 gap-1">
                          <Clock className="h-3 w-3" /> {s.lead_time_days}d Lead Time
                        </Badge>
                        <Badge variant="secondary" className="gap-1 font-mono">
                          <Layers className="h-3 w-3" /> MOQ: {s.min_order_qty} units
                        </Badge>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-border/50 flex flex-wrap items-center justify-between text-xs text-muted-foreground gap-2">
                      <div className="flex items-center gap-3">
                        {s.email && (
                          <span className="flex items-center gap-1">
                            <Mail className="h-3 w-3" /> {s.email}
                          </span>
                        )}
                        {s.phone && (
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {s.phone}
                          </span>
                        )}
                      </div>
                      <div className="text-right">
                        <span>Payment: {s.payment_terms}</span>
                      </div>
                    </div>
                  </Card>
                ))
              )}
            </div>
          </TabsContent>

          <TabsContent value="add" className="flex-1 overflow-y-auto pt-3">
            <form onSubmit={handleSubmit} className="space-y-4 max-w-xl mx-auto">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sup-name">Supplier Name *</Label>
                  <Input
                    id="sup-name"
                    required
                    placeholder="e.g. Parle Agro Distributors"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sup-code">Vendor Code</Label>
                  <Input
                    id="sup-code"
                    placeholder="e.g. SUP-PARLE-01"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sup-category">Category</Label>
                  <select
                    id="sup-category"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="Dairy">Dairy</option>
                    <option value="Bakery">Bakery</option>
                    <option value="Beverages">Beverages</option>
                    <option value="Snacks">Snacks</option>
                    <option value="Staples">Staples</option>
                    <option value="Personal Care">Personal Care</option>
                    <option value="General">General</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sup-lead">Lead Time (Days)</Label>
                  <Input
                    id="sup-lead"
                    type="number"
                    min={1}
                    max={30}
                    value={leadTime}
                    onChange={(e) => setLeadTime(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sup-moq">Min Order Qty (MOQ)</Label>
                  <Input
                    id="sup-moq"
                    type="number"
                    min={1}
                    value={moq}
                    onChange={(e) => setMoq(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sup-terms">Payment Terms</Label>
                  <Input
                    id="sup-terms"
                    placeholder="e.g. Net 15, Advance"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sup-contact">Contact Person</Label>
                  <Input
                    id="sup-contact"
                    placeholder="e.g. Rajesh Kumar"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sup-email">Email</Label>
                  <Input
                    id="sup-email"
                    type="email"
                    placeholder="orders@vendor.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sup-phone">Phone</Label>
                  <Input
                    id="sup-phone"
                    placeholder="+91 98000 00000"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full mt-4" disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                Save Supplier to Catalog
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
