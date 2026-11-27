import { useState, useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Sparkles, MessageSquare, LayoutDashboard, Network, Plus, Radio, Shield, UserCheck, Package, ChevronDown, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentStore } from "@/hooks/useStores";
import { useAuth } from "@/contexts/AuthContext";
import AIAssistant from "./AIAssistant";
import { AddStoreDialog } from "./dialogs/AddStoreDialog";
import { AuthDialog } from "./auth/AuthDialog";
import { DatabaseStatusDialog } from "./dialogs/DatabaseStatusDialog";
import { connectionManager, type ConnectionStatus } from "@/lib/connectionManager";

const ADD = "__add_store__";

const AppHeader = () => {
  const { stores, store, setStoreId, selectStoreCode } = useCurrentStore();
  const { role, profile, isAdmin, isPicker, canAddStore, canManageNetwork } = useAuth();
  const [showChat, setShowChat] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [dbOpen, setDbOpen] = useState(false);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>(connectionManager.getStatus());
  const { search } = useLocation();

  useEffect(() => {
    return connectionManager.subscribe(setConnStatus);
  }, []);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${
      isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
    }`;

  const roleBadge = () => {
    switch (role) {
      case "admin":
        return (
          <Badge variant="outline" className="border-purple-500/40 bg-purple-500/10 text-purple-400 gap-1 cursor-pointer hover:bg-purple-500/20">
            <Shield className="h-3 w-3" /> Admin <ChevronDown className="h-2.5 w-2.5 ml-0.5 opacity-60" />
          </Badge>
        );
      case "manager":
        return (
          <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-400 gap-1 cursor-pointer hover:bg-emerald-500/20">
            <UserCheck className="h-3 w-3" /> Manager <ChevronDown className="h-2.5 w-2.5 ml-0.5 opacity-60" />
          </Badge>
        );
      case "picker":
        return (
          <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-400 gap-1 cursor-pointer hover:bg-amber-500/20">
            <Package className="h-3 w-3" /> Picker <ChevronDown className="h-2.5 w-2.5 ml-0.5 opacity-60" />
          </Badge>
        );
    }
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-sm">
        <div className="container mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to={{ pathname: "/", search }} className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-ai shadow-glow-ai">
              <Sparkles className="h-6 w-6 text-primary-foreground" />
            </div>
            <div className="hidden sm:block">
              <h1 className="text-xl font-bold text-foreground">DarkStore AI</h1>
              <p className="text-xs text-muted-foreground">Intelligent Store Management</p>
            </div>
          </Link>

          <nav className="flex items-center gap-1" aria-label="Main">
            <NavLink to={{ pathname: "/", search }} end className={navClass}>
              <LayoutDashboard className="h-4 w-4" /> Store
            </NavLink>
            <NavLink to={{ pathname: "/channels", search }} className={navClass}>
              <Radio className="h-4 w-4" /> Channels
            </NavLink>
            {canManageNetwork && (
              <NavLink to={{ pathname: "/network", search }} className={navClass}>
                <Network className="h-4 w-4" /> Network
              </NavLink>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {/* Real-time sync engine indicator */}
            <div onClick={() => setDbOpen(true)} className="cursor-pointer" title="Data Engine & Real-Time Sync Status">
              <Badge
                variant="outline"
                className="hidden sm:inline-flex border-emerald-500/40 bg-emerald-500/10 text-emerald-400 gap-1.5 hover:bg-emerald-500/20 text-xs font-medium py-1"
              >
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                {connStatus.mode === "cloud" ? "Cloud Sync" : "Real-Time Engine"}
              </Badge>
            </div>

            {/* Role indicator & Switcher button */}
            <div onClick={() => setAuthOpen(true)} title="Click to switch role / authenticate">
              {roleBadge()}
            </div>

            <Select
              value={store?.id ?? ""}
              onValueChange={(v) => (v === ADD ? setAddOpen(true) : setStoreId(v))}
              disabled={!stores.length}
            >
              <SelectTrigger className="w-52" aria-label="Select store">
                <SelectValue placeholder="Loading stores…" />
              </SelectTrigger>
              <SelectContent>
                {stores.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="font-mono text-xs text-muted-foreground">{s.code}</span> {s.name}
                  </SelectItem>
                ))}
                {canAddStore && (
                  <>
                    <SelectSeparator />
                    <SelectItem value={ADD}>
                      <span className="flex items-center gap-1"><Plus className="h-3 w-3" /> Add store</span>
                    </SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
            <Button onClick={() => setShowChat((s) => !s)} className="bg-gradient-ai shadow-glow-ai transition-opacity hover:opacity-90">
              <MessageSquare className="h-4 w-4 md:mr-2" />
              <span className="hidden md:inline">{showChat ? "Hide AI Assistant" : "Ask AI Assistant"}</span>
            </Button>
          </div>
        </div>
      </header>

      {showChat && store && <AIAssistant key={store.id} store={store} onClose={() => setShowChat(false)} />}
      <AddStoreDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        existingCodes={stores.map((s) => s.code)}
        onCreated={selectStoreCode}
      />
      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
      <DatabaseStatusDialog open={dbOpen} onOpenChange={setDbOpen} />
    </>
  );
};

export default AppHeader;
