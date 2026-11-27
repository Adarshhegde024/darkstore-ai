import { useState, useEffect } from "react";
import { Database, Activity, RefreshCw, Zap, Server, Cloud } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { connectionManager, type ConnectionStatus } from "@/lib/connectionManager";
import { localDataEngine } from "@/lib/localDataEngine";
import { toast } from "@/components/ui/use-toast";
import { getBackendUrl, setBackendUrl, pingBackend } from "@/lib/apiConfig";

interface DatabaseStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DatabaseStatusDialog({ open, onOpenChange }: DatabaseStatusDialogProps) {
  const [status, setStatus] = useState<ConnectionStatus>(connectionManager.getStatus());
  const [isSimActive, setIsSimActive] = useState(localDataEngine.isSimulationActive());
  const [customUrl, setCustomUrl] = useState(
    (typeof window !== "undefined" && localStorage.getItem("darkstore_custom_supabase_url")) || "",
  );
  const [customKey, setCustomKey] = useState(
    (typeof window !== "undefined" && localStorage.getItem("darkstore_custom_supabase_key")) || "",
  );
  const [testing, setTesting] = useState(false);
  const [backendUrl, setBackendUrlInput] = useState(getBackendUrl());
  const [backendStatus, setBackendStatus] = useState<"idle" | "checking" | "online" | "offline">("idle");
  const [backendLatency, setBackendLatency] = useState<number | null>(null);

  useEffect(() => {
    return connectionManager.subscribe(setStatus);
  }, []);

  const handleToggleSimulation = (checked: boolean) => {
    if (checked) {
      localDataEngine.startSimulation(20_000);
      setIsSimActive(true);
      toast({ title: "Live Simulation Started", description: "Generating real-time quick commerce orders every 20s." });
    } else {
      localDataEngine.stopSimulation();
      setIsSimActive(false);
      toast({ title: "Simulation Paused", description: "Real-time background orders paused." });
    }
  };

  const handleSimulateNow = () => {
    localDataEngine.simulateLiveOrder();
    toast({ title: "Order Simulated", description: "Incoming partner quick commerce order processed live!" });
  };

  const handleSaveCustom = async () => {
    if (!customUrl || !customKey) {
      toast({ title: "Fields required", description: "Please enter both Supabase URL and Anon Key.", variant: "destructive" });
      return;
    }
    setTesting(true);
    connectionManager.configureCustomSupabase(customUrl, customKey);
    const ok = await connectionManager.checkHealth();
    setTesting(false);
    if (ok) {
      toast({ title: "Connected to Supabase", description: "Cloud database verified and active!" });
    } else {
      toast({
        title: "Connection Failed",
        description: "Could not reach remote Supabase. Keeping Real-Time Local Engine active.",
        variant: "destructive",
      });
    }
  };

  const handleTestBackend = async () => {
    setBackendStatus("checking");
    const res = await pingBackend(backendUrl);
    if (res.ok) {
      setBackendStatus("online");
      setBackendLatency(res.latencyMs ?? 35);
      setBackendUrl(backendUrl);
      toast({ title: "Render Backend Online", description: `Connected to Render service in ${res.latencyMs}ms.` });
    } else {
      setBackendStatus("offline");
      toast({ title: "Backend Offline", description: "Could not reach Render endpoint. Make sure the service is running.", variant: "destructive" });
    }
  };

  const handleResetToLocal = () => {
    connectionManager.clearCustomSupabase();
    setCustomUrl("");
    setCustomKey("");
    connectionManager.setMode("local");
    localDataEngine.resetToDemoData();
    toast({ title: "Reset Complete", description: "Reset to fresh demo dataset on Real-Time Local Engine." });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/20 text-primary">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>Data Engine & Cloud Deployment</DialogTitle>
              <DialogDescription>DarkStore AI operational backend & sync controls</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          {/* Active Status Pill */}
          <div className="flex items-center justify-between rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
              <div>
                <p className="font-semibold text-foreground">
                  {status.mode === "cloud" ? "Supabase Cloud Connected" : "Real-Time Local Engine (Active)"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {status.mode === "cloud"
                    ? "Live sync enabled via PostgreSQL & WebSocket channels"
                    : "Zero-latency reactive in-memory state with persistence"}
                </p>
              </div>
            </div>
            <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs">
              Live
            </Badge>
          </div>

          {/* Render Backend Integration Card */}
          <div className="space-y-3 rounded-lg border border-border p-3 bg-secondary/20">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Cloud className="h-3.5 w-3.5 text-blue-400" /> Render Backend Service (Render.com)
              </Label>
              {backendStatus === "online" && (
                <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[10px]">
                  Online ({backendLatency}ms)
                </Badge>
              )}
              {backendStatus === "offline" && (
                <Badge variant="outline" className="border-destructive/30 bg-destructive/10 text-destructive text-[10px]">
                  Offline
                </Badge>
              )}
            </div>
            <div className="space-y-2">
              <div>
                <Label className="text-xs">Render API Endpoint</Label>
                <Input
                  placeholder="https://darkstore-ai-backend.onrender.com"
                  value={backendUrl}
                  onChange={(e) => setBackendUrlInput(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1 text-xs gap-1"
                  onClick={handleTestBackend}
                  disabled={backendStatus === "checking" || !backendUrl}
                >
                  {backendStatus === "checking" ? <RefreshCw className="h-3 w-3 animate-spin mr-1" /> : <Zap className="h-3 w-3 text-amber-400" />}
                  Test Backend Connection
                </Button>
              </div>
            </div>
          </div>

          {/* Real-time Order Simulation Control */}
          <div className="rounded-lg border border-border p-3 space-y-2 bg-secondary/30">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-primary" /> Real-Time Order Stream
                </Label>
                <p className="text-xs text-muted-foreground">
                  Simulates incoming Swiggy/Blinkit orders & live inventory updates
                </p>
              </div>
              <Switch checked={isSimActive} onCheckedChange={handleToggleSimulation} />
            </div>
            <Button size="sm" variant="outline" className="w-full text-xs gap-1.5" onClick={handleSimulateNow}>
              <Zap className="h-3.5 w-3.5 text-amber-400" /> Trigger Instant Sample Order Now
            </Button>
          </div>

          {/* Connect Custom Cloud Database */}
          <div className="space-y-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5" /> Remote Supabase Project (Optional)
              </Label>
            </div>
            <div className="space-y-2">
              <div>
                <Label className="text-xs">Project URL</Label>
                <Input
                  placeholder="https://xyzcompany.supabase.co"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-xs">Anon Public Key</Label>
                <Input
                  type="password"
                  placeholder="eyJhbGciOiJIUzI1NiIsIn..."
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={handleSaveCustom}
                  disabled={testing || !customUrl}
                >
                  {testing ? <RefreshCw className="h-3 w-3 animate-spin mr-1" /> : null}
                  Connect Cloud
                </Button>
                <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={handleResetToLocal}>
                  Reset Demo
                </Button>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="sm:justify-between">
          <p className="text-[11px] text-muted-foreground self-center">
            Frontend: Vercel Ready · Backend: Render Ready
          </p>
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
