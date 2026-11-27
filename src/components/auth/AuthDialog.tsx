import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Shield, UserCheck, Package, Check, Loader2, LogOut, KeyRound } from "lucide-react";
import { useAuth, type UserRole } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useCurrentStore } from "@/hooks/useStores";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AuthDialog({ open, onOpenChange }: Props) {
  const { role, user, profile, setDemoRole, signIn, signUp, signOut, isLoading } = useAuth();
  const { store } = useCurrentStore();
  const { toast } = useToast();

  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [selectedRole, setSelectedRole] = useState<UserRole>("picker");

  const handleRoleSelect = (newRole: UserRole) => {
    setDemoRole(newRole, newRole === "admin" ? null : store?.id);
    toast({
      title: `Switched role to ${newRole.toUpperCase()}`,
      description:
        newRole === "admin"
          ? "Full system access: network transfers, partner credentials, store creation."
          : newRole === "manager"
          ? "Store management: purchase orders, restock, store settings."
          : "Floor operations: order picking & packing, physical stock adjustments.",
    });
    onOpenChange(false);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (authMode === "signin") {
        await signIn(email, password);
        toast({ title: "Signed in successfully" });
      } else {
        await signUp(email, password, fullName, selectedRole);
        toast({ title: "Account created", description: "You are now logged in." });
      }
      onOpenChange(false);
    } catch (err) {
      toast({
        title: "Authentication failed",
        description: (err as Error).message,
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" /> Role & Authentication
          </DialogTitle>
          <DialogDescription>
            Test role-based access restrictions or sign in with your Supabase account.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="roles" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="roles">Active Role Switcher</TabsTrigger>
            <TabsTrigger value="account">User Account</TabsTrigger>
          </TabsList>

          <TabsContent value="roles" className="space-y-3 pt-3">
            <p className="text-xs text-muted-foreground">
              Select a persona to test permissions and UI guards across the dark store network:
            </p>

            <div
              onClick={() => handleRoleSelect("admin")}
              className={`cursor-pointer rounded-lg border p-3 transition-all hover:border-primary ${
                role === "admin" ? "border-primary bg-primary/10 shadow-sm" : "border-border bg-card"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="rounded-md bg-purple-500/20 p-2 text-purple-400">
                    <Shield className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">Administrator</span>
                      <Badge variant="outline" className="text-[10px] border-purple-500/40 text-purple-400">Full Access</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Multi-store network overview, channel partner API credentials, add stores.
                    </p>
                  </div>
                </div>
                {role === "admin" && <Check className="h-4 w-4 text-primary" />}
              </div>
            </div>

            <div
              onClick={() => handleRoleSelect("manager")}
              className={`cursor-pointer rounded-lg border p-3 transition-all hover:border-primary ${
                role === "manager" ? "border-primary bg-primary/10 shadow-sm" : "border-border bg-card"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="rounded-md bg-emerald-500/20 p-2 text-emerald-400">
                    <UserCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">Store Manager</span>
                      <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-400">Store Ops</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Manage inventory, generate purchase orders, restock, inter-store transfers.
                    </p>
                  </div>
                </div>
                {role === "manager" && <Check className="h-4 w-4 text-primary" />}
              </div>
            </div>

            <div
              onClick={() => handleRoleSelect("picker")}
              className={`cursor-pointer rounded-lg border p-3 transition-all hover:border-primary ${
                role === "picker" ? "border-primary bg-primary/10 shadow-sm" : "border-border bg-card"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="rounded-md bg-amber-500/20 p-2 text-amber-400">
                    <Package className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">Warehouse Picker</span>
                      <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-400">Floor Picker</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Pick & pack incoming delivery orders, dispatch, record physical inventory count.
                    </p>
                  </div>
                </div>
                {role === "picker" && <Check className="h-4 w-4 text-primary" />}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="account" className="space-y-4 pt-3">
            {user ? (
              <div className="space-y-3 rounded-lg border border-border p-4 bg-card/60">
                <p className="text-xs text-muted-foreground">Currently signed in as:</p>
                <div className="space-y-1">
                  <p className="font-medium text-sm">{profile.full_name || user.email}</p>
                  <p className="text-xs text-muted-foreground font-mono">{user.email}</p>
                  <Badge variant="secondary" className="mt-1 capitalize">Role: {role}</Badge>
                </div>
                <Button variant="outline" size="sm" onClick={() => signOut()} className="w-full mt-2">
                  <LogOut className="mr-2 h-4 w-4" /> Sign Out
                </Button>
              </div>
            ) : (
              <form onSubmit={handleAuthSubmit} className="space-y-3">
                <div className="flex gap-2 mb-2">
                  <Button
                    type="button"
                    variant={authMode === "signin" ? "default" : "outline"}
                    size="sm"
                    className="flex-1"
                    onClick={() => setAuthMode("signin")}
                  >
                    Sign In
                  </Button>
                  <Button
                    type="button"
                    variant={authMode === "signup" ? "default" : "outline"}
                    size="sm"
                    className="flex-1"
                    onClick={() => setAuthMode("signup")}
                  >
                    Register
                  </Button>
                </div>

                {authMode === "signup" && (
                  <div className="space-y-1">
                    <Label htmlFor="fullname">Full Name</Label>
                    <Input
                      id="fullname"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Rahul Sharma"
                      required
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <Label htmlFor="email">Email address</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@darkstore.ai"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                  />
                </div>

                {authMode === "signup" && (
                  <div className="space-y-1">
                    <Label htmlFor="role-select">Select Primary Role</Label>
                    <select
                      id="role-select"
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={selectedRole}
                      onChange={(e) => setSelectedRole(e.target.value as UserRole)}
                    >
                      <option value="picker">Warehouse Picker</option>
                      <option value="manager">Store Manager</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </div>
                )}

                <Button type="submit" className="w-full mt-2" disabled={isLoading}>
                  {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {authMode === "signin" ? "Sign In" : "Create Account"}
                </Button>
              </form>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
