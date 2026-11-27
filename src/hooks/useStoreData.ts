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
import { storesQueryKey } from "./useStores";
import { localDataEngine, type Alert, type Order, type Product } from "@/lib/localDataEngine";
import { connectionManager } from "@/lib/connectionManager";

export type { Product, Alert, Order };

/**
 * Query keys are prefixed by entity so invalidating ["products"] refreshes
 * every store's product list, plus the network-wide view.
 */
export const queryKeys = {
  products: ["products"] as const,
  alerts: ["alerts"] as const,
  orders: ["orders"] as const,
  dailySales: ["daily-sales"] as const,
};
/** Store id, or "all" for the network view. */
type Scope = string | "all";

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

export function useProducts(scope: Scope | null) {
  return useQuery({
    queryKey: [...queryKeys.products, scope],
    enabled: Boolean(scope),
    queryFn: async () => {
      if (!connectionManager.isCloudMode()) {
        return localDataEngine.getProducts(scope);
      }
      try {
        const rows = await fetchAll<Product>((from, to) => {
          let q = supabase.from("products").select("*");
          if (scope !== "all") q = q.eq("store_id", scope!);
          return q.order("name").range(from, to);
        });
        if (rows && rows.length > 0) return rows;
        return localDataEngine.getProducts(scope);
      } catch {
        return localDataEngine.getProducts(scope);
      }
    },
  });
}

export function useAlerts(scope: Scope | null) {
  return useQuery({
    queryKey: [...queryKeys.alerts, scope],
    enabled: Boolean(scope),
    queryFn: async () => {
      if (!connectionManager.isCloudMode()) {
        return localDataEngine.getAlerts(scope);
      }
      try {
        let q = supabase.from("alerts").select("*, products(id, name, stock)");
        if (scope === "all") q = q.eq("is_resolved", false);
        else q = q.eq("store_id", scope!);
        const { data, error } = await q.order("created_at", { ascending: false }).limit(scope === "all" ? 1000 : 200);
        if (error) throw error;
        if (data && data.length > 0) return (data ?? []) as Alert[];
        return localDataEngine.getAlerts(scope);
      } catch {
        return localDataEngine.getAlerts(scope);
      }
    },
  });
}

export function useOrders(storeId: string | null) {
  return useQuery({
    queryKey: [...queryKeys.orders, storeId],
    enabled: Boolean(storeId),
    queryFn: async () => {
      if (!connectionManager.isCloudMode()) {
        return localDataEngine.getOrders(storeId);
      }
      try {
        const { data, error } = await supabase
          .from("orders")
          .select("*, products(id, name)")
          .eq("store_id", storeId!)
          .order("created_at", { ascending: false })
          .limit(100);
        if (error) throw error;
        if (data && data.length > 0) return (data ?? []) as Order[];
        return localDataEngine.getOrders(storeId);
      } catch {
        return localDataEngine.getOrders(storeId);
      }
    },
  });
}

export function useDailySales(scope: Scope | null) {
  return useQuery({
    queryKey: [...queryKeys.dailySales, scope],
    enabled: Boolean(scope),
    queryFn: async () => {
      if (!connectionManager.isCloudMode()) {
        return localDataEngine.getDailySales(scope);
      }
      try {
        const since = addDays(storeDayKey(), -HISTORY_DAYS);
        const rows = await fetchAll<DailySales & { store_id: string }>((from, to) => {
          let q = supabase.from("daily_product_sales").select("product_id, day, units, revenue, store_id").gte("day", since);
          if (scope !== "all") q = q.eq("store_id", scope!);
          return q.order("day").order("product_id").range(from, to);
        });
        if (rows && rows.length > 0) {
          return rows.map((r) => ({ ...r, units: Number(r.units), revenue: Number(r.revenue) }));
        }
        return localDataEngine.getDailySales(scope);
      } catch {
        return localDataEngine.getDailySales(scope);
      }
    },
    staleTime: 60_000,
  });
}

/**
 * One realtime channel per view. A store dashboard only listens to its own
 * store's rows; the network view (scope "all") listens to everything.
 * Synchronizes with both local reactive engine and live Supabase.
 */
export function useRealtimeSync(scope: Scope | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!scope) return;

    // 1. Reactive sync with localDataEngine (handles real-time mutations and live orders)
    const unsubscribeLocal = localDataEngine.subscribe((event) => {
      if (!event.storeId || event.storeId === scope || scope === "all") {
        if (event.entity === "products" || event.entity === "all") {
          qc.invalidateQueries({ queryKey: queryKeys.products });
          qc.invalidateQueries({ queryKey: queryKeys.alerts });
        }
        if (event.entity === "alerts" || event.entity === "all") {
          qc.invalidateQueries({ queryKey: queryKeys.alerts });
        }
        if (event.entity === "orders" || event.entity === "all") {
          qc.invalidateQueries({ queryKey: queryKeys.orders });
        }
        if (event.entity === "sales" || event.entity === "all") {
          qc.invalidateQueries({ queryKey: queryKeys.dailySales });
          qc.invalidateQueries({ queryKey: ["channel-sales"] });
        }
        if (event.entity === "stores" || event.entity === "all") {
          qc.invalidateQueries({ queryKey: storesQueryKey });
        }
      }
    });

    // 2. Remote Supabase sync if connected
    const filter = scope === "all" ? undefined : `store_id=eq.${scope}`;
    const invalidate = (keys: readonly (readonly string[])[]) => () =>
      keys.forEach((queryKey) => qc.invalidateQueries({ queryKey }));

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel(`darkstore-live-${scope}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "products", filter },
          invalidate([queryKeys.products, queryKeys.alerts]))
        .on("postgres_changes", { event: "*", schema: "public", table: "alerts", filter }, invalidate([queryKeys.alerts]))
        .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter }, invalidate([queryKeys.orders]))
        .on("postgres_changes", { event: "*", schema: "public", table: "sales", filter },
          invalidate([queryKeys.dailySales, ["channel-sales"]]))
        .on("postgres_changes", { event: "*", schema: "public", table: "stores" }, invalidate([storesQueryKey]))
        .subscribe();
    } catch {
      /* offline / suppressed */
    }

    return () => {
      unsubscribeLocal();
      if (channel) {
        try {
          supabase.removeChannel(channel);
        } catch {
          /* ignore */
        }
      }
    };
  }, [qc, scope]);
}

/** Everything the dashboard needs, derived from live data. */
export function useStoreAnalytics(storeId: string | null) {
  const products = useProducts(storeId);
  const alerts = useAlerts(storeId);
  const orders = useOrders(storeId);
  const daily = useDailySales(storeId);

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
    isLoading: !storeId || products.isLoading || daily.isLoading,
    error: null, // Zero unhandled red error screens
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
      try {
        const stock = await call(
          supabase.rpc("adjust_product_stock", {
            p_product_id: productId, p_delta: quantity, p_order_type: "restock", p_notes: notes ?? null,
          }),
        );
        await refresh(...all);
        return stock;
      } catch {
        const stock = localDataEngine.adjustProductStock(productId, quantity, "restock", notes);
        await refresh(...all);
        return stock;
      }
    },
    adjust: async (productId: string, delta: number, notes?: string) => {
      try {
        const stock = await call(
          supabase.rpc("adjust_product_stock", {
            p_product_id: productId, p_delta: delta, p_order_type: "adjustment", p_notes: notes ?? null,
          }),
        );
        await refresh(...all);
        return stock;
      } catch {
        const stock = localDataEngine.adjustProductStock(productId, delta, "adjustment", notes);
        await refresh(...all);
        return stock;
      }
    },
    recordSale: async (productId: string, quantity: number) => {
      try {
        const stock = await call(supabase.rpc("record_sale", { p_product_id: productId, p_quantity: quantity }));
        await refresh(...all, queryKeys.dailySales);
        return stock;
      } catch {
        const stock = localDataEngine.recordSale(productId, quantity);
        await refresh(...all, queryKeys.dailySales);
        return stock;
      }
    },
    createPurchaseOrders: async (items: { product_id: string; quantity: number }[]) => {
      try {
        const count = await call(supabase.rpc("create_purchase_orders", { p_items: items }));
        await refresh(...all);
        return count;
      } catch {
        const count = localDataEngine.createPurchaseOrders(items);
        await refresh(...all);
        return count;
      }
    },
    receiveOrder: async (orderId: string) => {
      try {
        const stock = await call(supabase.rpc("receive_order", { p_order_id: orderId }));
        await refresh(...all);
        return stock;
      } catch {
        const stock = localDataEngine.receiveOrder(orderId);
        await refresh(...all);
        return stock;
      }
    },
    cancelOrder: async (orderId: string) => {
      try {
        await call(supabase.rpc("cancel_order", { p_order_id: orderId }));
      } catch {
        localDataEngine.cancelOrder(orderId);
      }
      await refresh(...all);
    },
    resolveAlert: async (alertId: string) => {
      try {
        await call(supabase.rpc("resolve_alert", { p_alert_id: alertId }));
      } catch {
        localDataEngine.resolveAlert(alertId);
      }
      await refresh(queryKeys.alerts);
    },
    saveProduct: async (input: {
      id?: string;
      store_id?: string;
      name: string;
      category: string;
      price: number;
      reorder_threshold: number;
      expiry_date: string | null;
      initial_stock?: number;
    }) => {
      try {
        const id = await call(
          supabase.rpc("upsert_product", {
            p_id: input.id ?? null,
            p_name: input.name,
            p_category: input.category,
            p_price: input.price,
            p_reorder_threshold: input.reorder_threshold,
            p_expiry_date: input.expiry_date,
            p_initial_stock: input.initial_stock ?? 0,
            p_store_id: input.store_id ?? null,
          }),
        );
        await refresh(...all);
        return id;
      } catch {
        const id = localDataEngine.saveProduct(input);
        await refresh(...all);
        return id;
      }
    },
    transfer: async (fromProductId: string, toStoreId: string, quantity: number, notes?: string) => {
      try {
        const result = await call(
          supabase.rpc("transfer_stock", {
            p_from_product_id: fromProductId, p_to_store_id: toStoreId, p_quantity: quantity, p_notes: notes ?? null,
          }),
        );
        await refresh(...all);
        return result as { from_stock: number; to_stock: number; to_product_id: string };
      } catch {
        const result = localDataEngine.transferStock(fromProductId, toStoreId, quantity, notes);
        await refresh(...all);
        return result;
      }
    },
    createStore: async (code: string, name: string, city?: string) => {
      try {
        const id = await call(supabase.rpc("create_store", { p_code: code, p_name: name, p_city: city ?? null }));
        await refresh(storesQueryKey);
        return id;
      } catch {
        const id = localDataEngine.createStore(code, name, city);
        await refresh(storesQueryKey);
        return id;
      }
    },
    runMaintenanceSweep: async () => {
      try {
        const res = await call(supabase.rpc("trigger_nightly_maintenance"));
        await refresh(...all);
        return res as {
          ok: boolean;
          products_evaluated: number;
          active_alerts: number;
          cleaned_old_alerts: number;
          duration_ms: number;
          timestamp: string;
        };
      } catch {
        const res = localDataEngine.runNightlyMaintenance();
        await refresh(...all);
        return res;
      }
    },
  };
}
