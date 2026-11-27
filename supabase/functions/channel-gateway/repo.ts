import type { SupabaseClient } from "npm:@supabase/supabase-js@2.75.0";
import type { Repo } from "./handler.ts";

/** Supabase-backed Repo. Uses the service role (bypasses RLS). */
export function supabaseRepo(db: SupabaseClient): Repo {
  const must = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw new Error((r.error as { message?: string }).message ?? "Database error");
    return r.data;
  };

  return {
    async getChannelSecret(code) {
      const ch = must(await db.from("channels").select("id").eq("code", code).eq("is_active", true).maybeSingle());
      if (!ch) return null;
      const s = must(await db.from("channel_secrets").select("webhook_secret").eq("channel_id", ch.id).maybeSingle());
      return s?.webhook_secret ?? null;
    },

    async getChannelCredentials(code) {
      const res = await db.rpc("get_channel_credentials", { p_channel_code: code });
      if (res.error || !res.data || !(res.data as unknown[]).length) return null;
      const row = (res.data as unknown as Record<string, unknown>[])[0];
      return {
        apiKey: (row.api_key as string) ?? undefined,
        apiSecret: (row.api_secret as string) ?? undefined,
        merchantId: (row.merchant_id as string) ?? undefined,
        baseUrl: (row.base_url as string) ?? undefined,
        environment: ((row.environment as string) ?? "sandbox") as "sandbox" | "production",
      };
    },

    async setChannelVerified(code, ok) {
      await db.rpc("set_channel_verified", { p_channel_code: code, p_ok: ok });
    },

    async ingestOrder(code, e) {
      return must(
        await db.rpc("ingest_channel_order", {
          p_channel_code: code,
          p_store_code: e.storeCode,
          p_external_order_id: e.externalOrderId,
          p_items: e.items.map((i) => ({ sku: i.sku, quantity: i.quantity, unit_price: i.unitPrice })),
          p_customer_area: e.customerArea ?? null,
          p_placed_at: e.placedAt ?? new Date().toISOString(),
        }),
      );
    },

    async findOrder(code, externalOrderId) {
      const ch = must(await db.from("channels").select("id").eq("code", code).maybeSingle());
      if (!ch) return null;
      return must(
        await db.from("channel_orders").select("id, store_id, status")
          .eq("channel_id", ch.id).eq("external_order_id", externalOrderId).maybeSingle(),
      );
    },

    async updateOrderStatus(orderId, status, source) {
      must(await db.rpc("update_channel_order_status", { p_order_id: orderId, p_status: status, p_source: source }));
    },

    async getStoreIdByCode(code) {
      const s = must(await db.from("stores").select("id").eq("code", code.toUpperCase()).maybeSingle());
      return s?.id ?? null;
    },

    async getSimContext(storeId) {
      const store = must(await db.from("stores").select("code").eq("id", storeId).maybeSingle());
      if (!store) return null;
      const live = must(
        await db.from("store_channels").select("channel_id, channels(code)").eq("store_id", storeId).eq("is_live", true),
      ) as unknown as { channel_id: string; channels: { code: string } }[];
      const listings = must(
        await db.from("channel_listings")
          .select("external_sku, price, published_qty, channels(code), products(demand_level)")
          .eq("store_id", storeId).eq("is_listed", true).gt("published_qty", 0).limit(2000),
      ) as unknown as { external_sku: string; price: number; published_qty: number; channels: { code: string }; products: { demand_level: string | null } }[];
      return {
        storeCode: store.code,
        channels: live.map((l) => ({ code: l.channels.code })),
        listings: listings.map((l) => ({
          channelCode: l.channels.code,
          sku: l.external_sku,
          price: Number(l.price),
          publishedQty: l.published_qty,
          demandLevel: l.products?.demand_level ?? null,
        })),
      };
    },

    async getOpenOrders(storeId) {
      const rows = must(
        await db.from("channel_orders").select("id, status, updated_at").eq("store_id", storeId)
          .in("status", ["accepted", "packed", "dispatched"]).order("updated_at").limit(50),
      );
      return (rows ?? []).map((r) => ({ id: r.id, status: r.status, updatedAt: r.updated_at }));
    },

    async getPendingListings(storeId, limit) {
      const rows = must(
        await db.from("channel_listings")
          .select("id, channel_id, external_sku, published_qty, price, is_listed, channels(code, name)")
          .eq("store_id", storeId).eq("sync_status", "pending").limit(limit),
      ) as unknown as { id: string; channel_id: string; external_sku: string; published_qty: number; price: number; is_listed: boolean; channels: { code: string; name: string } }[];
      return rows.map((r) => ({ ...r, channel_code: r.channels.code, channel_name: r.channels.name }));
    },

    async completeSync(ids, ok, error) {
      if (!ids.length) return;
      must(await db.rpc("complete_listing_sync", { p_listing_ids: ids, p_ok: ok, p_error: error ?? null }));
    },

    async logEvent(storeId, channelId, kind, message) {
      must(await db.from("channel_events").insert({ store_id: storeId, channel_id: channelId, kind, message }));
    },
  };
}
