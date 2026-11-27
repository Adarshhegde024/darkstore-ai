import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Settings2, TrendingDown, TrendingUp, Key, CheckCircle2, ShieldAlert } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useChannelActions, useChannelCredentialsStatus, type Channel, type StoreChannel } from "@/hooks/useChannels";
import type { Product } from "@/hooks/useStoreData";
import { channelAvailableQty, type ChannelBreakdownRow } from "@/lib/channels";
import { formatINR } from "@/lib/metrics";
import { ChannelCredentialsDialog } from "./ChannelCredentialsDialog";

export const ChannelDot = ({ color, className = "" }: { color: string; className?: string }) => (
  <span className={`inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full ${className}`} style={{ backgroundColor: color }} />
);

export const ChannelBadge = ({ channel }: { channel: Pick<Channel, "name" | "color"> }) => (
  <span
    className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium"
    style={{ backgroundColor: `${channel.color}26`, color: channel.color }}
  >
    <ChannelDot color={channel.color} className="h-2 w-2" />
    {channel.name}
  </span>
);

interface SettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  channel: Channel;
  config?: StoreChannel;
  products: Product[];
}

function ChannelSettingsDialog({ open, onOpenChange, storeId, channel, config, products }: SettingsProps) {
  const [live, setLive] = useState(false);
  const [pct, setPct] = useState("0");
  const [units, setUnits] = useState("0");
  const [saving, setSaving] = useState(false);
  const { setStoreChannel } = useChannelActions();
  const { toast } = useToast();

  useEffect(() => {
    if (!open) return;
    setLive(config?.is_live ?? false);
    setPct(String(config?.buffer_pct ?? 0));
    setUnits(String(config?.buffer_units ?? 0));
  }, [open, config]);

  const p = Number(pct);
  const u = Number(units);
  const valid = Number.isInteger(p) && p >= 0 && p <= 90 && Number.isInteger(u) && u >= 0 && u <= 1000;
  const sample = [...products].sort((a, b) => a.stock - b.stock).slice(0, 4);

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      await setStoreChannel(storeId, channel.id, live, p, u);
      toast({ title: `${channel.name} updated`, description: live ? "Stock is re-published to the channel now." : "Channel paused: it now shows 0 stock." });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Couldn't save", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ChannelDot color={channel.color} /> {channel.name}
          </DialogTitle>
          <DialogDescription>
            All channels sell from one shared stock pool. A safety buffer holds back stock from this channel so a
            sync delay can't cause an oversell.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Selling on {channel.name}</p>
              <p className="text-xs text-muted-foreground">Paused channels show 0 stock and reject new orders.</p>
            </div>
            <Switch checked={live} onCheckedChange={setLive} aria-label="Live" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="buf-pct">Buffer (% of stock)</Label>
              <Input id="buf-pct" type="number" min={0} max={90} value={pct} onChange={(e) => setPct(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="buf-units">Buffer (units)</Label>
              <Input id="buf-units" type="number" min={0} max={1000} value={units} onChange={(e) => setUnits(e.target.value)} />
            </div>
          </div>
          {!valid && <p className="text-xs text-destructive">Use whole numbers: 0–90 % and 0–1000 units.</p>}
          {valid && sample.length > 0 && (
            <div className="rounded-lg bg-secondary/40 p-3 text-xs">
              <p className="mb-2 font-medium text-muted-foreground">Preview: what {channel.name} will show</p>
              {sample.map((s) => (
                <div key={s.id} className="flex justify-between">
                  <span className="truncate">{s.name}</span>
                  <span>
                    {s.stock} in stock → <strong>{live ? channelAvailableQty(s.stock, p, u) : 0}</strong>
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Commission (contract rate): {Number(channel.commission_pct)}%</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={!valid || saving}>{saving ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface CardsProps {
  storeId: string;
  rows: ChannelBreakdownRow[];
  configs: StoreChannel[];
  ordersToday: Map<string, number>;
  products: Product[];
}

export function ChannelCards({ storeId, rows, configs, ordersToday, products }: CardsProps) {
  const [editing, setEditing] = useState<Channel | null>(null);
  const [credsChannel, setCredsChannel] = useState<Channel | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { setStoreChannel } = useChannelActions();
  const { data: credentialsStatus } = useChannelCredentialsStatus();
  const { toast } = useToast();
  const cfg = new Map(configs.map((c) => [c.channel_id, c]));
  const credsMap = new Map((credentialsStatus ?? []).map((s) => [s.channel_code, s]));

  const toggle = async (channel: Channel, c?: StoreChannel) => {
    setBusy(channel.id);
    try {
      await setStoreChannel(storeId, channel.id, !c?.is_live, c?.buffer_pct ?? 0, c?.buffer_units ?? 0);
    } catch (e) {
      toast({ title: "Couldn't update channel", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(({ channel, units, revenue, commission, net, sharePct, unitsWowPct }) => {
          const c = cfg.get(channel.id);
          const credStatus = credsMap.get(channel.code);
          const isProd = credStatus?.environment === "production";
          const hasKey = Boolean(credStatus?.has_api_key);

          return (
            <Card key={channel.id} className={`relative overflow-hidden border-border bg-card p-4 ${c?.is_live ? "" : "opacity-70"}`}>
              <div className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: channel.color }} />
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate font-semibold text-foreground">{channel.name}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {c?.is_live ? "Live" : "Paused"} · buffer {c?.buffer_pct ?? 0}% + {c?.buffer_units ?? 0}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Switch
                    checked={Boolean(c?.is_live)}
                    disabled={busy === channel.id}
                    onCheckedChange={() => toggle(channel as Channel, c)}
                    aria-label={`${channel.name} live`}
                  />
                  {channel.kind !== "direct" && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground"
                      onClick={() => setCredsChannel(channel as Channel)}
                      title={`${channel.name} API Credentials`}
                    >
                      <Key className="h-4 w-4" />
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing(channel as Channel)} aria-label={`${channel.name} settings`}>
                    <Settings2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {channel.kind !== "direct" && (
                <div className="mb-3 flex items-center gap-1.5">
                  {isProd && hasKey ? (
                    <Badge variant="outline" className="h-4 border-success/40 bg-success/10 px-1.5 text-[10px] text-success font-medium">
                      <CheckCircle2 className="mr-1 h-2.5 w-2.5" /> Production API
                    </Badge>
                  ) : isProd ? (
                    <Badge variant="outline" className="h-4 border-warning/40 bg-warning/10 px-1.5 text-[10px] text-warning font-medium">
                      <ShieldAlert className="mr-1 h-2.5 w-2.5" /> Key Required
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="h-4 border-primary/30 bg-primary/10 px-1.5 text-[10px] text-primary font-medium">
                      Sandbox Simulator
                    </Badge>
                  )}
                  {credStatus?.merchant_id && (
                    <span className="font-mono text-[10px] text-muted-foreground truncate max-w-[120px]">
                      {credStatus.merchant_id}
                    </span>
                  )}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <p className="text-muted-foreground">Orders today</p>
                  <p className="text-lg font-bold text-foreground">{ordersToday.get(channel.id) ?? 0}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Units 7d</p>
                  <p className="text-lg font-bold text-foreground">{units}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Week over week</p>
                  <p className={`flex items-center gap-0.5 text-sm font-semibold ${unitsWowPct === null ? "text-muted-foreground" : unitsWowPct >= 0 ? "text-success" : "text-destructive"}`}>
                    {unitsWowPct === null ? "—" : (
                      <>
                        {unitsWowPct >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                        {unitsWowPct >= 0 ? "+" : ""}{unitsWowPct}%
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="mt-3 space-y-1 text-xs">
                <div className="flex justify-between"><span className="text-muted-foreground">Gross (7d)</span><span>{formatINR(revenue)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Commission {Number(channel.commission_pct)}%</span><span>−{formatINR(commission)}</span></div>
                <div className="flex justify-between font-semibold"><span>Net payout</span><span>{formatINR(net)}</span></div>
              </div>
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>Revenue share</span><span>{sharePct}%</span></div>
                <div className="h-1.5 rounded-full bg-secondary">
                  <div className="h-1.5 rounded-full transition-all" style={{ width: `${sharePct}%`, backgroundColor: channel.color }} />
                </div>
              </div>
              {channel.kind === "direct" && <Badge variant="secondary" className="mt-3 text-[10px]">Includes manual / POS sales</Badge>}
            </Card>
          );
        })}
      </div>
      {editing && (
        <ChannelSettingsDialog
          open={Boolean(editing)}
          onOpenChange={(o) => !o && setEditing(null)}
          storeId={storeId}
          channel={editing}
          config={cfg.get(editing.id)}
          products={products}
        />
      )}
      <ChannelCredentialsDialog
        open={Boolean(credsChannel)}
        onOpenChange={(o) => !o && setCredsChannel(null)}
        channels={rows.map((r) => r.channel as Channel)}
        initialChannelCode={credsChannel?.code}
      />
    </>
  );
}
