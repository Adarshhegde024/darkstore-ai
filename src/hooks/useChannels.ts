import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { addDays, storeDayKey } from "@/lib/forecast";
import { queryKeys } from "./useStoreData";

export type Channel = Tables<"channels">;
export type StoreChannel = Tables<"store_channels">;
export type ChannelListing = Tables<"channel_listings">;
export type ChannelEvent = Tables<"channel_events">;
export type ChannelOrder = Tables<"channel_orders"> & { channel_order_items: Tables<"channel_order_items">[] };

export const channelKeys = {
  channels: ["channels"] as const,
  storeChannels: ["store-channels"] as const,
  listings: ["channel-listings"] as const,
  orders: ["channel-orders"] as const,
  events: ["channel-events"] as const,
  sales: ["channel-sales"] as const,
};

const must = <T,>(r: { data: T | null; error: unknown }): T => {
  if (r.error) throw r.error;
  return (r.data ?? []) as T;
};

export function useChannels() {
  return useQuery({
    queryKey: channelKeys.channels,
    queryFn: async () => must(await supabase.from("channels").select("*").eq("is_active", true).order("kind", { ascending: false }).order("name")),
    staleTime: 60_000,
  });
}

export function useStoreChannels(storeId: string | null) {
  return useQuery({
    queryKey: [...channelKeys.storeChannels, storeId],
    enabled: Boolean(storeId),
    queryFn: async () => must(await supabase.from("store_channels").select("*").eq("store_id", storeId!)),
  });
}

export function useListings(storeId: string | null) {
  return useQuery({
    queryKey: [...channelKeys.listings, storeId],
    enabled: Boolean(storeId),
    queryFn: async () => {
      const rows: ChannelListing[] = [];
      for (let from = 0; ; from += 1000) {
        const page = must(
          await supabase.from("channel_listings").select("*").eq("store_id", storeId!).order("id").range(from, from + 999),
        );
        rows.push(...page);
        if (page.length < 1000) return rows;
      }
    },
  });
}

export function useChannelOrders(storeId: string | null, limit = 60) {
  return useQuery({
    queryKey: [...channelKeys.orders, storeId],
    enabled: Boolean(storeId),
    queryFn: async () =>
      must(
        await supabase
          .from("channel_orders")
          .select("*, channel_order_items(*)")
          .eq("store_id", storeId!)
          .order("placed_at", { ascending: false })
          .limit(limit),
      ) as ChannelOrder[],
  });
}

export function useChannelEvents(storeId: string | null) {
  return useQuery({
    queryKey: [...channelKeys.events, storeId],
    enabled: Boolean(storeId),
    queryFn: async () =>
      must(
        await supabase.from("channel_events").select("*").eq("store_id", storeId!).order("created_at", { ascending: false }).limit(40),
      ),
  });
}

export function useChannelSales(storeId: string | null) {
  return useQuery({
    queryKey: [...channelKeys.sales, storeId],
    enabled: Boolean(storeId),
    queryFn: async () =>
      must(
        await supabase
          .from("daily_channel_sales")
          .select("channel_id, day, units, revenue")
          .eq("store_id", storeId!)
          .gte("day", addDays(storeDayKey(), -14))
          .limit(5000),
      ).map((r) => ({ ...r, units: Number(r.units), revenue: Number(r.revenue) })),
  });
}

/**
 * Live updates for the channel hub. A single order can change dozens of
 * listings at once, so invalidations are batched (250 ms) to avoid refetch storms.
 */
export function useChannelRealtime(storeId: string | null) {
  const qc = useQueryClient();
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (!storeId) return;
    const queue = (...keys: (readonly string[])[]) => () => {
      keys.forEach((k) => pending.current.add(k[0]));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const keysToRefresh = [...pending.current];
        pending.current.clear();
        keysToRefresh.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      }, 250);
    };
    const filter = `store_id=eq.${storeId}`;
    const channel = supabase
      .channel(`channel-hub-${storeId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_orders", filter }, queue(channelKeys.orders))
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_listings", filter }, queue(channelKeys.listings))
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_events", filter }, queue(channelKeys.events))
      .on("postgres_changes", { event: "*", schema: "public", table: "store_channels", filter }, queue(channelKeys.storeChannels))
      .on("postgres_changes", { event: "*", schema: "public", table: "channels" }, queue(channelKeys.channels))
      .on("postgres_changes", { event: "*", schema: "public", table: "products", filter }, queue(queryKeys.products, queryKeys.alerts))
      .on("postgres_changes", { event: "*", schema: "public", table: "sales", filter }, queue(channelKeys.sales, queryKeys.dailySales))
      .subscribe();
    return () => {
      clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [qc, storeId]);
}

// ---------------------------------------------------------------- actions

const gatewayUrl = (path: string) => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/channel-gateway/${path}`;

async function callGateway<T>(path: string, body: unknown): Promise<T> {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const res = await fetch(gatewayUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `Gateway error (${res.status})`);
  return data as T;
}

async function rpc(promise: PromiseLike<{ error: unknown }>) {
  const { error } = await promise;
  if (error) throw new Error((error as { message?: string }).message ?? "Request failed");
}

export interface SimulateResult {
  created: { channel: string; status: string; reason: string | null }[];
  advanced: number;
  synced: { channel: string; count: number; ok: boolean; mode: string }[];
}

export function useChannelActions() {
  const qc = useQueryClient();
  const refresh = (...keys: (readonly string[])[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k[0]] })));

  return {
    setStoreChannel: async (storeId: string, channelId: string, isLive: boolean, bufferPct: number, bufferUnits: number) => {
      await rpc(supabase.rpc("set_store_channel", {
        p_store_id: storeId, p_channel_id: channelId, p_is_live: isLive, p_buffer_pct: bufferPct, p_buffer_units: bufferUnits,
      }));
      await refresh(channelKeys.storeChannels, channelKeys.listings, channelKeys.events);
    },
    setListing: async (listingId: string, isListed: boolean, price?: number) => {
      await rpc(supabase.rpc("set_listing", { p_listing_id: listingId, p_is_listed: isListed, p_price: price ?? null }));
      await refresh(channelKeys.listings);
    },
    updateOrderStatus: async (orderId: string, status: string) => {
      await rpc(supabase.rpc("update_channel_order_status", { p_order_id: orderId, p_status: status, p_source: "store" }));
      await refresh(channelKeys.orders, channelKeys.events, channelKeys.listings, queryKeys.products, channelKeys.sales);
    },
    simulate: async (storeId: string, orders?: number) => {
      const r = await callGateway<SimulateResult>("simulate", { store_id: storeId, orders });
      await refresh(channelKeys.orders, channelKeys.events, channelKeys.listings, queryKeys.products, channelKeys.sales, queryKeys.alerts);
      return r;
    },
    syncNow: async (storeId: string) => {
      const r = await callGateway<{ synced: SimulateResult["synced"] }>("sync", { store_id: storeId });
      await refresh(channelKeys.listings, channelKeys.events);
      return r.synced;
    },
    webhookUrl: (channelCode: string) => gatewayUrl(`webhook/${channelCode}`),
  };
}
