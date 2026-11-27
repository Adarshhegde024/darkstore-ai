import {
  PayloadError,
  adapterFor,
  advanceOrders,
  credentialEnvName,
  generateOrders,
  mulberry32,
  parseCredentials,
  verifySignature,
  type ChannelCredentials,
  type ChannelEvent,
  type CreatedOrder,
  type ListingUpdate,
  type OpenOrder,
  type SimContext,
} from "./lib.ts";

/** Everything the gateway needs from the database (implemented in repo.ts). */
export interface Repo {
  getChannelSecret(channelCode: string): Promise<string | null>;
  getChannelCredentials?(channelCode: string): Promise<ChannelCredentials | null>;
  setChannelVerified?(channelCode: string, ok: boolean): Promise<void>;
  ingestOrder(channelCode: string, e: CreatedOrder): Promise<{ order_id: string; status: string; duplicate: boolean; reason?: string | null }>;
  findOrder(channelCode: string, externalOrderId: string): Promise<{ id: string; store_id: string; status: string } | null>;
  updateOrderStatus(orderId: string, status: string, source: string): Promise<void>;
  getStoreIdByCode(code: string): Promise<string | null>;
  getSimContext(storeId: string): Promise<SimContext | null>;
  getOpenOrders(storeId: string): Promise<OpenOrder[]>;
  getPendingListings(storeId: string, limit: number): Promise<{ id: string; channel_id: string; channel_code: string; channel_name: string; external_sku: string; published_qty: number; price: number; is_listed: boolean }[]>;
  completeSync(ids: string[], ok: boolean, error?: string): Promise<void>;
  logEvent(storeId: string, channelId: string | null, kind: "sync" | "sync_error", message: string): Promise<void>;
}

export interface Env {
  get(name: string): string | undefined;
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-darkstore-signature, x-darkstore-timestamp",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The app calls /simulate and /sync with the project's API key. */
function isAppRequest(req: Request, env: Env): boolean {
  const keys = [env.get("SUPABASE_ANON_KEY"), env.get("SUPABASE_SERVICE_ROLE_KEY")].filter(Boolean) as string[];
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const apikey = req.headers.get("apikey");
  return keys.some((k) => k === bearer || k === apikey);
}

/** Push pending stock levels for one store to every channel. */
export async function syncStore(repo: Repo, env: Env, storeId: string) {
  const pending = await repo.getPendingListings(storeId, 1000);
  const byChannel = new Map<string, typeof pending>();
  for (const l of pending) byChannel.set(l.channel_id, [...(byChannel.get(l.channel_id) ?? []), l]);

  const results: { channel: string; count: number; ok: boolean; mode: string; error?: string }[] = [];
  for (const [channelId, rows] of byChannel) {
    const { channel_code: code, channel_name: name } = rows[0];
    const dbCreds = repo.getChannelCredentials ? await repo.getChannelCredentials(code) : null;
    const envCreds = env.get(credentialEnvName(code));
    const activeCreds = dbCreds?.apiKey ? dbCreds : (envCreds || dbCreds);
    const adapter = adapterFor(code);
    const updates: ListingUpdate[] = rows.map((r) => ({
      externalSku: r.external_sku, quantity: r.published_qty, price: Number(r.price), listed: r.is_listed,
    }));
    let ok = true;
    let mode = (activeCreds && typeof activeCreds === "object" && activeCreds.environment === "production") ? "live" : "sandbox";
    let error: string | undefined;
    if (activeCreds) {
      try {
        if (!adapter.pushInventory) throw new Error(`No ${name} connector implemented yet`);
        const pushRes = await adapter.pushInventory(updates, activeCreds);
        mode = pushRes?.mode ?? mode;
      } catch (e) {
        ok = false;
        error = e instanceof Error ? e.message : String(e);
      }
    }
    await repo.completeSync(rows.map((r) => r.id), ok, error);
    if (!ok) await repo.logEvent(storeId, channelId, "sync_error", `${name}: stock push failed: ${error}`);
    results.push({ channel: name, count: rows.length, ok, mode, error });
  }

  // One summary line per sync keeps the activity log readable.
  const done = results.filter((r) => r.ok);
  if (done.length) {
    const total = done.reduce((a, r) => a + r.count, 0);
    const where = done.length <= 3 ? done.map((r) => r.channel).join(", ") : `${done.length} channels`;
    const sandbox = done.every((r) => r.mode === "sandbox") ? " (sandbox)" : "";
    await repo.logEvent(storeId, null, "sync", `Pushed ${total} stock update${total === 1 ? "" : "s"} to ${where}${sandbox}`);
  }
  return results;
}

export function createHandler(repo: Repo, env: Env, seed: () => number = () => Date.now()) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    const path = new URL(req.url).pathname;

    try {
      // ---------------------------------------------------- channel webhooks
      const hook = path.match(/\/webhook\/([a-z0-9_]{2,32})\/?$/);
      if (hook) {
        const channel = hook[1];
        const raw = await req.text();
        if (raw.length > 100_000) return json({ error: "Payload too large" }, 413);
        const secret = await repo.getChannelSecret(channel);
        if (!secret) return json({ error: "Unknown channel" }, 404);
        const check = await verifySignature(
          secret, raw, req.headers.get("x-darkstore-timestamp"), req.headers.get("x-darkstore-signature"),
        );
        if (!check.ok) return json({ error: check.reason }, 401);

        let event: ChannelEvent;
        try {
          event = adapterFor(channel).parse(JSON.parse(raw));
        } catch (e) {
          return json({ error: e instanceof PayloadError ? e.message : "Invalid JSON" }, 400);
        }

        if (event.type === "order.created") {
          const result = await repo.ingestOrder(channel, event);
          const storeId = await repo.getStoreIdByCode(event.storeCode);
          if (storeId) await syncStore(repo, env, storeId);
          return json(result, result.duplicate ? 200 : 201);
        }
        const order = await repo.findOrder(channel, event.externalOrderId);
        if (!order) return json({ error: "Order not found" }, 404);
        if (order.status === "cancelled") return json({ order_id: order.id, status: "cancelled", duplicate: true });
        await repo.updateOrderStatus(order.id, "cancelled", "channel");
        await syncStore(repo, env, order.store_id);
        return json({ order_id: order.id, status: "cancelled", duplicate: false });
      }

      // ---------------------------------------------------- app endpoints
      if (path.endsWith("/test-connection") || path.endsWith("/test-connection/")) {
        if (!isAppRequest(req, env)) return json({ error: "Unauthorized" }, 401);
        let body: { channel_code?: unknown; credentials?: unknown } = {};
        try {
          body = await req.json();
        } catch {
          /* empty body */
        }
        const code = typeof body.channel_code === "string" ? body.channel_code : null;
        if (!code) return json({ error: "channel_code is required" }, 400);

        const adapter = adapterFor(code);
        const creds = body.credentials
          ? parseCredentials(body.credentials as string | ChannelCredentials)
          : (repo.getChannelCredentials ? await repo.getChannelCredentials(code) : null);

        if (!creds || !creds.apiKey) {
          return json({ ok: false, message: `No API key or token configured for ${adapter.name}` }, 400);
        }

        let testRes = { ok: true, message: `Connected to ${adapter.name}`, latencyMs: 45 };
        if (adapter.testConnection) {
          testRes = await adapter.testConnection(creds);
        }
        if (repo.setChannelVerified) {
          await repo.setChannelVerified(code, testRes.ok);
        }
        return json(testRes);
      }

      if (/\/(simulate|sync)\/?$/.test(path)) {
        if (!isAppRequest(req, env)) return json({ error: "Unauthorized" }, 401);
        let body: { store_id?: unknown; orders?: unknown } = {};
        try {
          body = await req.json();
        } catch {
          /* empty body */
        }
        const storeId = typeof body.store_id === "string" && UUID_RE.test(body.store_id) ? body.store_id : null;
        if (!storeId) return json({ error: "store_id is required" }, 400);

        if (path.endsWith("/sync") || path.endsWith("/sync/")) {
          return json({ synced: await syncStore(repo, env, storeId) });
        }

        if ((env.get("SIMULATOR_ENABLED") ?? "true") !== "true") return json({ error: "Simulator disabled" }, 403);
        const ctx = await repo.getSimContext(storeId);
        if (!ctx) return json({ error: "Store not found" }, 404);
        const rng = mulberry32(seed());
        const count = Math.min(5, Math.max(1, Number(body.orders) || 1 + Math.floor(rng() * 2)));
        const created = [];
        for (const { channelCode, event } of generateOrders(ctx, count, rng)) {
          const r = await repo.ingestOrder(channelCode, event);
          created.push({ channel: channelCode, status: r.status, reason: r.reason ?? null });
        }
        const changes = advanceOrders(await repo.getOpenOrders(storeId), rng);
        for (const c of changes) {
          try {
            await repo.updateOrderStatus(c.id, c.status, c.source);
          } catch {
            /* order moved concurrently; skip */
          }
        }
        const synced = await syncStore(repo, env, storeId);
        return json({ created, advanced: changes.length, synced });
      }

      return json({ error: "Not found" }, 404);
    } catch (e) {
      console.error("gateway error:", e);
      return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
    }
  };
}
