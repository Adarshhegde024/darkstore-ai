import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CheckCircle2, AlertCircle, Key, Lock, Eye, EyeOff, Loader2, Copy, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useChannelActions, useChannelCredentialsStatus, type Channel } from "@/hooks/useChannels";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Channel[];
  initialChannelCode?: string;
}

const DEFAULT_ENDPOINTS: Record<string, string> = {
  swiggy_instamart: "https://partner.swiggy.com",
  blinkit: "https://api.blinkit.com",
  zepto: "https://api.zepto.com",
  flipkart_minutes: "https://api.flipkart.net",
  amazon_now: "https://sellingpartnerapi-fe.amazon.com",
  bigbasket: "https://api.bigbasket.com",
};

export function ChannelCredentialsDialog({ open, onOpenChange, channels, initialChannelCode }: Props) {
  const externalChannels = channels.filter((c) => c.kind !== "direct");
  const [selectedCode, setSelectedCode] = useState(initialChannelCode || externalChannels[0]?.code || "");
  const { data: credentialsStatus, refetch: refetchStatus } = useChannelCredentialsStatus();
  const { saveCredentials, testConnection } = useChannelActions();
  const { toast } = useToast();

  const [environment, setEnvironment] = useState<"sandbox" | "production">("sandbox");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [merchantId, setMerchantId] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const selectedChannel = externalChannels.find((c) => c.code === selectedCode) || externalChannels[0];
  const channelStatus = credentialsStatus?.find((s) => s.channel_code === selectedCode);

  useEffect(() => {
    if (initialChannelCode) setSelectedCode(initialChannelCode);
  }, [initialChannelCode]);

  useEffect(() => {
    if (selectedChannel) {
      setBaseUrl(DEFAULT_ENDPOINTS[selectedChannel.code] || "https://api.example.com");
      if (channelStatus) {
        setEnvironment(channelStatus.environment || "sandbox");
        setMerchantId(channelStatus.merchant_id || "");
      } else {
        setEnvironment("sandbox");
        setMerchantId("");
      }
      setApiKey("");
      setApiSecret("");
    }
  }, [selectedCode, selectedChannel, channelStatus]);

  const handleTest = async () => {
    if (!selectedChannel) return;
    if (environment === "production" && !apiKey.trim() && !channelStatus?.has_api_key) {
      toast({
        title: "API Key required",
        description: "Please enter your production API Key or Bearer Token to test.",
        variant: "destructive",
      });
      return;
    }

    setTesting(true);
    try {
      const res = await testConnection(selectedChannel.code, {
        apiKey: apiKey.trim() || undefined,
        apiSecret: apiSecret.trim() || undefined,
        merchantId: merchantId.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        environment,
      });

      if (res.ok) {
        toast({
          title: "Connection verified",
          description: `${res.message} ${res.latencyMs ? `(${res.latencyMs}ms)` : ""}`,
        });
        await refetchStatus();
      } else {
        toast({
          title: "Connection test failed",
          description: res.message,
          variant: "destructive",
        });
      }
    } catch (e) {
      toast({
        title: "Test connection error",
        description: (e as Error).message,
        variant: "destructive",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!selectedChannel) return;
    setSaving(true);
    try {
      await saveCredentials({
        channelCode: selectedChannel.code,
        apiKey: apiKey.trim(),
        apiSecret: apiSecret.trim() || undefined,
        merchantId: merchantId.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        environment,
      });

      toast({
        title: "Credentials saved",
        description: `${selectedChannel.name} is now set to ${environment === "production" ? "Live Production" : "Sandbox Simulator"} mode.`,
      });
      await refetchStatus();
      onOpenChange(false);
    } catch (e) {
      toast({
        title: "Couldn't save credentials",
        description: (e as Error).message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Key className="h-5 w-5 text-primary" /> Channel Partner API Credentials
          </DialogTitle>
          <DialogDescription>
            Configure commercial seller API keys, merchant identifiers, and switch between Sandbox simulation and live delivery app integration.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Channel selector */}
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <Label htmlFor="channel-select" className="text-xs text-muted-foreground">Select Channel</Label>
              <Select value={selectedCode} onValueChange={setSelectedCode}>
                <SelectTrigger id="channel-select" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {externalChannels.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground">Current Mode</Label>
              <div className="pt-1">
                {channelStatus?.environment === "production" ? (
                  <Badge className="bg-success/20 text-success border-success/30">
                    <CheckCircle2 className="mr-1 h-3 w-3" /> Live Production
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="bg-primary/20 text-primary border-primary/30">
                    Sandbox Simulator
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Environment Tabs */}
          <div>
            <Label className="text-xs text-muted-foreground mb-1 block">Environment Mode</Label>
            <Tabs value={environment} onValueChange={(v) => setEnvironment(v as "sandbox" | "production")}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="sandbox">Sandbox Simulator</TabsTrigger>
                <TabsTrigger value="production">Live Production</TabsTrigger>
              </TabsList>
            </Tabs>
            <p className="mt-1 text-xs text-muted-foreground">
              {environment === "production"
                ? "Live mode pushes stock levels to the actual delivery app API and receives live customer orders."
                : "Sandbox mode uses safe local simulation with zero risk to live stores."}
            </p>
          </div>

          {/* Credential Inputs */}
          <div className="space-y-3 rounded-lg border border-border p-4 bg-card/50">
            <div className="space-y-1">
              <Label htmlFor="api-key" className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                {selectedChannel?.code === "blinkit"
                  ? "X-Merchant-Token"
                  : selectedChannel?.code === "zepto"
                  ? "Seller Bearer Token"
                  : "Partner API Key"}
              </Label>
              <div className="relative">
                <Input
                  id="api-key"
                  type={showApiKey ? "text" : "password"}
                  placeholder={channelStatus?.has_api_key ? "•••••••••••••••• (API Key configured)" : "Enter live API token"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="pr-10 font-mono text-sm"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full px-3 text-muted-foreground"
                  onClick={() => setShowApiKey(!showApiKey)}
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="merchant-id">Merchant / Outlet ID</Label>
                <Input
                  id="merchant-id"
                  placeholder="e.g. SWIGGY-OUT-1029"
                  value={merchantId}
                  onChange={(e) => setMerchantId(e.target.value)}
                  className="font-mono text-sm"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="api-secret">API Secret (Optional)</Label>
                <Input
                  id="api-secret"
                  type="password"
                  placeholder="For HMAC header signing"
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                  className="font-mono text-sm"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="base-url">Base API Endpoint</Label>
              <Input
                id="base-url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://partner.swiggy.com"
                className="font-mono text-xs"
              />
            </div>
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={handleTest}
            disabled={testing || saving}
          >
            {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
            Test Connection
          </Button>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save Credentials
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
