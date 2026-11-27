import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  HISTORY_DAYS,
  addDays,
  buildProductInsights,
  buildStoreForecast,
  storeDayKey,
  type DailySales,
} from "@/lib/forecast";
import { computeDashboardMetrics } from "@/lib/metrics";

export type Product = Tables<"products">;
export type Alert = Tables<"alerts"> & { products?: Pick<Product, "id" | "name" | "stock"> | null };
export type Order = Tables<"orders"> & { products?: Pick<Product, "id" | "name"> | null };

export const queryKeys = {
  products: ["products"] as const,
  alerts: ["alerts"] as const,
  orders: ["orders"] as const,
  dailySales: ["daily-sales"] as const,
};

const PAGE = 1000;

/** Fetch every row of a query, paging past PostgREST's max_rows. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export function useProducts() {
  return useQuery({
    queryKey: queryKeys.products,
    queryFn: () =>
      fetchAll<Product>((from, to) => supabase.from("products").select("*").order("name").range(from, to)),
  });
}

export function useAlerts() {
  return useQuery({
    queryKey: queryKeys.alerts,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alerts")
        .select("*, products(id, name, stock)")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Alert[];
    },
  });
}

export function useOrders() {
  return useQuery({
    queryKey: queryKeys.orders,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("*, products(id, name)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Order[];
    },
  });
}

export function useDailySales() {
  return useQuery({
    queryKey: queryKeys.dailySales,
    queryFn: async () => {
      const since = addDays(storeDayKey(), -HISTORY_DAYS);
      const rows = await fetchAll<DailySales>((from, to) =>
        supabase
          .from("daily_product_sales")
          .select("product_id, day, units, revenue")
          .gte("day", since)
          .order("day")
          .range(from, to),
      );
      return rows.map((r) => ({ ...r, units: Number(r.units), revenue: Number(r.revenue) }));
    },
    staleTime: 60_000,
  });
}

/** One realtime channel for the whole dashboard; refreshes queries on change. */
export function useRealtimeSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const invalidate = (keys: readonly (readonly string[])[]) => () =>
      keys.forEach((queryKey) => qc.invalidateQueries({ queryKey }));
    const channel = supabase
      .channel("darkstore-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "products" },
        invalidate([queryKeys.products, queryKeys.alerts]))
      .on("postgres_changes", { event: "*", schema: "public", table: "alerts" }, invalidate([queryKeys.alerts]))
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, invalidate([queryKeys.orders]))
      .on("postgres_changes", { event: "*", schema: "public", table: "sales" }, invalidate([queryKeys.dailySales]))
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc]);
}

/** Everything the dashboard needs, derived from live data. */
export function useStoreAnalytics() {
  const products = useProducts();
  const alerts = useAlerts();
  const orders = useOrders();
  const daily = useDailySales();

  const derived = useMemo(() => {
    if (!products.data || !daily.data) return null;
    const now = new Date();
    const today = storeDayKey(now);
    const insights = buildProductInsights(products.data, daily.data, today, now);
    const forecast = buildStoreForecast(products.data, daily.data, insights, today);
    const metrics = computeDashboardMetrics(
      products.data,
      daily.data,
      insights,
      alerts.data ?? [],
      forecast.accuracy,
      today,
      now,
    );
    return { insights, forecast, metrics };
  }, [products.data, daily.data, alerts.data]);

  return {
    products: products.data ?? [],
    alerts: alerts.data ?? [],
    orders: orders.data ?? [],
    insights: derived?.insights ?? new Map(),
    forecast: derived?.forecast ?? null,
    metrics: derived?.metrics ?? null,
    isLoading: products.isLoading || daily.isLoading,
    error: products.error ?? daily.error ?? alerts.error ?? orders.error ?? null,
    refetch: () => Promise.all([products.refetch(), alerts.refetch(), orders.refetch(), daily.refetch()]),
  };
}

// ---------------------------------------------------------------- actions

function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Something went wrong";
}

async function call<T>(promise: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await promise;
  if (error) throw new Error(errorMessage(error));
  return data;
}

export function useStoreActions() {
  const qc = useQueryClient();
  const refresh = (...keys: (readonly string[])[]) =>
    Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
  const all = [queryKeys.products, queryKeys.alerts, queryKeys.orders];

  return {
    restock: async (productId: string, quantity: number, notes?: string) => {
      const stock = await call(
        supabase.rpc("adjust_product_stock", {
          p_product_id: productId, p_delta: quantity, p_order_type: "restock", p_notes: notes ?? null,
        }),
      );
      await refresh(...all);
      return stock;
    },
    adjust: async (productId: string, delta: number, notes?: string) => {
      const stock = await call(
        supabase.rpc("adjust_product_stock", {
          p_product_id: productId, p_delta: delta, p_order_type: "adjustment", p_notes: notes ?? null,
        }),
      );
      await refresh(...all);
      return stock;
    },
    recordSale: async (productId: string, quantity: number) => {
      const stock = await call(supabase.rpc("record_sale", { p_product_id: productId, p_quantity: quantity }));
      await refresh(...all, queryKeys.dailySales);
      return stock;
    },
    createPurchaseOrders: async (items: { product_id: string; quantity: number }[]) => {
      const count = await call(supabase.rpc("create_purchase_orders", { p_items: items }));
      await refresh(...all);
      return count;
    },
    receiveOrder: async (orderId: string) => {
      const stock = await call(supabase.rpc("receive_order", { p_order_id: orderId }));
      await refresh(...all);
      return stock;
    },
    cancelOrder: async (orderId: string) => {
      await call(supabase.rpc("cancel_order", { p_order_id: orderId }));
      await refresh(...all);
    },
    resolveAlert: async (alertId: string) => {
      await call(supabase.rpc("resolve_alert", { p_alert_id: alertId }));
      await refresh(queryKeys.alerts);
    },
    saveProduct: async (input: {
      id?: string;
      name: string;
      category: string;
      price: number;
      reorder_threshold: number;
      expiry_date: string | null;
      initial_stock?: number;
    }) => {
      const id = await call(
        supabase.rpc("upsert_product", {
          p_id: input.id ?? null,
          p_name: input.name,
          p_category: input.category,
          p_price: input.price,
          p_reorder_threshold: input.reorder_threshold,
          p_expiry_date: input.expiry_date,
          p_initial_stock: input.initial_stock ?? 0,
        }),
      );
      await refresh(...all);
      return id;
    },
  };
}
