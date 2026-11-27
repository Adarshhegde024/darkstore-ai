import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useChannelActions, type Channel } from "@/hooks/useChannels";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Channel[];
  storeCode: string;
}

/** How a channel (or its middleware) sends orders into the hub. */
export function WebhookSetupDialog({ open, onOpenChange, channels, storeCode }: Props) {
  const external = channels.filter((c) => c.kind !== "direct");
  const [code, setCode] = useState(external[0]?.code ?? "");
  const { webhookUrl } = useChannelActions();

  const example = JSON.stringify(
    {
      event: "order.created",
      order_id: "ZEP-10293",
      store_code: storeCode,
      items: [{ sku: "ZEP-1A2B3C4D", quantity: 2, unit_price: 20 }],
      customer_area: "HSR Layout",
      placed_at: new Date().toISOString(),
    },
    null,
    2,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Connect a channel</DialogTitle>
          <DialogDescription>
            Each delivery app (or the integration middleware you use with it) sends orders to its own webhook URL.
            Stock levels are pushed back automatically whenever the shared pool changes.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <Select value={code} onValueChange={setCode}>
            <SelectTrigger aria-label="Channel"><SelectValue /></SelectTrigger>
            <SelectContent>
              {external.map((c) => <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <div>
            <p className="mb-1 font-medium">1. Webhook URL</p>
            <code className="block break-all rounded bg-secondary p-2 text-xs">POST {webhookUrl(code)}</code>
          </div>
          <div>
            <p className="mb-1 font-medium">2. Sign every request</p>
            <p className="text-muted-foreground">
              Send <code className="text-xs">X-DarkStore-Timestamp</code> (Unix seconds) and{" "}
              <code className="text-xs">X-DarkStore-Signature: sha256=HMAC_SHA256(secret, timestamp + "." + body)</code>.
              Requests older than 5 minutes are refused. Each channel's secret is stored in the{" "}
              <code className="text-xs">channel_secrets</code> table, which only the server can read.
            </p>
          </div>
          <div>
            <p className="mb-1 font-medium">3. Payload</p>
            <pre className="max-h-48 overflow-auto rounded bg-secondary p-2 text-xs">{example}</pre>
            <p className="mt-1 text-muted-foreground">
              Cancel with <code className="text-xs">{`{"event":"order.cancelled","order_id":"ZEP-10293"}`}</code>. Repeated
              deliveries of the same order_id are ignored, so retries are safe.
            </p>
          </div>
          <div>
            <p className="mb-1 font-medium">4. Stock push-back</p>
            <p className="text-muted-foreground">
              Set the <code className="text-xs">CHANNEL_{code.toUpperCase()}_API_KEY</code> secret and add the channel's
              connector in <code className="text-xs">supabase/functions/channel-gateway/lib.ts</code>. Until then,
              stock pushes run in sandbox mode.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
