import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Sparkles, MessageSquare, LayoutDashboard, Network, Plus, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentStore } from "@/hooks/useStores";
import AIAssistant from "./AIAssistant";
import { AddStoreDialog } from "./dialogs/AddStoreDialog";

const ADD = "__add_store__";

const AppHeader = () => {
  const { stores, store, setStoreId, selectStoreCode } = useCurrentStore();
  const [showChat, setShowChat] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const { search } = useLocation();

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${
      isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
    }`;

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
            <NavLink to={{ pathname: "/network", search }} className={navClass}>
              <Network className="h-4 w-4" /> Network
            </NavLink>
          </nav>

          <div className="flex items-center gap-2">
            <Select
              value={store?.id ?? ""}
              onValueChange={(v) => (v === ADD ? setAddOpen(true) : setStoreId(v))}
              disabled={!stores.length}
            >
              <SelectTrigger className="w-56" aria-label="Select store">
                <SelectValue placeholder="Loading stores…" />
              </SelectTrigger>
              <SelectContent>
                {stores.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="font-mono text-xs text-muted-foreground">{s.code}</span> {s.name}
                  </SelectItem>
                ))}
                <SelectSeparator />
                <SelectItem value={ADD}>
                  <span className="flex items-center gap-1"><Plus className="h-3 w-3" /> Add store</span>
                </SelectItem>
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
    </>
  );
};

export default AppHeader;
