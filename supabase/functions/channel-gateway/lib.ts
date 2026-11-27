/**
 * Channel gateway — pure logic (no I/O): webhook signatures, channel
 * adapters, and the live order simulator. Unit tested in lib.test.ts.
 */

// ------------------------------------------------------------ signatures

const enc = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const MAX_SKEW_SECONDS = 300;

/**
 * Verify `X-DarkStore-Signature: sha256=<hex>` computed over
 * `${X-DarkStore-Timestamp}.${rawBody}`. Rejects stale timestamps (replays).
 */
export async function verifySignature(
  secret: string,
  rawBody: string,
  timestamp: string | null,
  signature: string | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!timestamp || !signature) return { ok: false, reason: "Missing signature headers" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "Stale or invalid timestamp" };
  }
  const expected = `sha256=${await hmacHex(secret, `${timestamp}.${rawBody}`)}`;
  return timingSafeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "Invalid signature" };
}

// ------------------------------------------------------------ adapters

export interface OrderItem {
  sku: string;
  quantity: number;
  unitPrice?: number;
}

export type ChannelEvent =
  | {
      type: "order.created";
      externalOrderId: string;
      storeCode: string;
      items: OrderItem[];
      customerArea?: string;
      placedAt?: string;
    }
  | { type: "order.cancelled"; externalOrderId: string };

export interface ListingUpdate {
  externalSku: string;
  quantity: number;
  price: number;
  listed: boolean;
}

/**
 * One adapter per channel. `parse` turns that channel's webhook payload into
 * a ChannelEvent; `pushInventory` sends stock levels to the channel's API.
 * Real partner APIs (Swiggy, Blinkit, Zepto, Flipkart, Amazon, BigBasket)
 * need seller credentials and their own payload formats: implement them here
 * once you have partner access. Until then every channel uses the generic
 * DarkStore format below, and stock pushes run in sandbox mode.
 */
export interface ChannelAdapter {
  parse(payload: unknown): ChannelEvent;
  pushInventory?(updates: ListingUpdate[], credentials: string): Promise<void>;
}

export class PayloadError extends Error {}

const str = (v: unknown, field: string, max = 80): string => {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new PayloadError(`${field} must be a non-empty string`);
  return v.trim();
};

/** The DarkStore generic webhook format (documented in the README). */
export const genericAdapter: ChannelAdapter = {
  parse(payload) {
    if (!payload || typeof payload !== "object") throw new PayloadError("Body must be a JSON object");
    const p = payload as Record<string, unknown>;
    const externalOrderId = str(p.order_id, "order_id");
    if (p.event === "order.cancelled") return { type: "order.cancelled", externalOrderId };
    if (p.event !== "order.created") throw new PayloadError("event must be order.created or order.cancelled");
    if (!Array.isArray(p.items) || p.items.length === 0 || p.items.length > 50) {
      throw new PayloadError("items must be an array of 1-50 items");
    }
    const items = p.items.map((raw, i) => {
      const it = (raw ?? {}) as Record<string, unknown>;
      const quantity = Number(it.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new PayloadError(`items[${i}].quantity must be 1-100`);
      const unitPrice = it.unit_price === undefined ? undefined : Number(it.unit_price);
      if (unitPrice !== undefined && !(unitPrice >= 0)) throw new PayloadError(`items[${i}].unit_price is invalid`);
      return { sku: str(it.sku, `items[${i}].sku`), quantity, unitPrice };
    });
    return {
      type: "order.created",
      externalOrderId,
      storeCode: str(p.store_code, "store_code", 16),
      items,
      customerArea: typeof p.customer_area === "string" ? p.customer_area.slice(0, 80) : undefined,
      placedAt: typeof p.placed_at === "string" && !Number.isNaN(Date.parse(p.placed_at)) ? p.placed_at : undefined,
    };
  },
};

/** Register real connectors here, e.g. `zepto: zeptoAdapter`. */
export const adapters: Record<string, ChannelAdapter> = {};

export const adapterFor = (code: string): ChannelAdapter => adapters[code] ?? genericAdapter;

export const credentialEnvName = (code: string) => `CHANNEL_${code.toUpperCase()}_API_KEY`;

// ------------------------------------------------------------ simulator

/** Small deterministic PRNG so the simulator is testable. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function weightedPick<T>(items: T[], weight: (t: T) => number, rng: () => number): T | undefined {
  const total = items.reduce((a, t) => a + Math.max(0, weight(t)), 0);
  if (total <= 0) return undefined;
  let x = rng() * total;
  for (const t of items) {
    x -= Math.max(0, weight(t));
    if (x < 0) return t;
  }
  return items[items.length - 1];
}

export interface SimListing {
  channelCode: string;
  sku: string;
  price: number;
  publishedQty: number;
  demandLevel: string | null;
}

export interface SimContext {
  storeCode: string;
  channels: { code: string }[];
  listings: SimListing[];
}

/** Typical order share by channel (unknown channels get a small default). */
export const CHANNEL_WEIGHTS: Record<string, number> = {
  blinkit: 30, swiggy_instamart: 26, zepto: 22, flipkart_minutes: 6, amazon_now: 6, bigbasket: 5,
};

const DEMAND_WEIGHT: Record<string, number> = { high: 3, medium: 2, low: 1 };

export const AREAS = [
  "Koramangala 5th Block", "HSR Layout Sector 2", "Indiranagar 12th Main", "BTM 2nd Stage", "Ejipura",
  "Domlur", "Jakkasandra", "HAL 2nd Stage", "Jeevan Bima Nagar", "Agara",
];

/**
 * Generate realistic channel orders. Channels are picked by market share,
 * items by demand level, and only from what each channel currently shows.
 * A small share of orders over-ask (as happens when a channel's cached stock
 * is stale) so oversell protection can be seen working.
 */
export type CreatedOrder = Extract<ChannelEvent, { type: "order.created" }>;

export function generateOrders(
  ctx: SimContext,
  count: number,
  rng: () => number,
  now = new Date(),
): { channelCode: string; event: CreatedOrder }[] {
  const out: { channelCode: string; event: CreatedOrder }[] = [];
  const channels = ctx.channels.filter((c) => c.code !== "direct");
  for (let n = 0; n < count; n++) {
    const channel = weightedPick(channels, (c) => CHANNEL_WEIGHTS[c.code] ?? 3, rng);
    if (!channel) break;
    const available = ctx.listings.filter((l) => l.channelCode === channel.code && l.publishedQty > 0);
    if (!available.length) continue;

    const lines = rng() < 0.6 ? 1 : rng() < 0.75 ? 2 : 3;
    const items: OrderItem[] = [];
    const used = new Set<string>();
    for (let i = 0; i < lines; i++) {
      const l = weightedPick(available.filter((a) => !used.has(a.sku)), (a) => DEMAND_WEIGHT[a.demandLevel ?? ""] ?? 1, rng);
      if (!l) break;
      used.add(l.sku);
      const overAsk = rng() < 0.04;
      const quantity = overAsk ? l.publishedQty + 1 + Math.floor(rng() * 3) : Math.min(l.publishedQty, rng() < 0.75 ? 1 : 2);
      items.push({ sku: l.sku, quantity: Math.min(100, quantity), unitPrice: l.price });
    }
    if (!items.length) continue;

    out.push({
      channelCode: channel.code,
      event: {
        type: "order.created",
        externalOrderId: `${channel.code.slice(0, 3).toUpperCase()}-${now.getTime().toString(36).toUpperCase()}${n}${Math.floor(rng() * 1e4)}`,
        storeCode: ctx.storeCode,
        items,
        customerArea: AREAS[Math.floor(rng() * AREAS.length)],
        placedAt: now.toISOString(),
      },
    });
  }
  return out;
}

export interface OpenOrder {
  id: string;
  status: "accepted" | "packed" | "dispatched";
  updatedAt: string;
}

export type StatusChange = { id: string; status: "packed" | "dispatched" | "delivered" | "cancelled"; source: "simulator" | "channel" };

/** Move open orders along (pick → dispatch → deliver) and occasionally cancel. */
export function advanceOrders(open: OpenOrder[], rng: () => number, now = new Date(), max = 4): StatusChange[] {
  const ageSec = (o: OpenOrder) => (now.getTime() - new Date(o.updatedAt).getTime()) / 1000;
  const changes: StatusChange[] = [];
  for (const o of [...open].sort((a, b) => ageSec(b) - ageSec(a))) {
    if (changes.length >= max) break;
    const age = ageSec(o);
    if ((o.status === "accepted" || o.status === "packed") && rng() < 0.03) {
      changes.push({ id: o.id, status: "cancelled", source: "channel" });
    } else if (o.status === "accepted" && age > 45 && rng() < 0.6) {
      changes.push({ id: o.id, status: "packed", source: "simulator" });
    } else if (o.status === "packed" && age > 60 && rng() < 0.6) {
      changes.push({ id: o.id, status: "dispatched", source: "simulator" });
    } else if (o.status === "dispatched" && age > 120 && rng() < 0.7) {
      changes.push({ id: o.id, status: "delivered", source: "simulator" });
    }
  }
  return changes;
}
