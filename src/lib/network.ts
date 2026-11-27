/**
 * Multi-store analytics: per-store KPIs and inter-store transfer suggestions.
 * Pure functions, unit tested.
 */
import {
  LEAD_TIME_DAYS,
  TARGET_COVER_DAYS,
  buildProductInsights,
  buildStoreForecast,
  getStockStatus,
  suggestOrderQty,
  type DailySales,
  type ProductInsight,
  type ProductLite,
} from "./forecast";
import { computeDashboardMetrics, type AlertLite, type DashboardMetrics } from "./metrics";

export interface StoreLite {
  id: string;
  code: string;
  name: string;
  city?: string | null;
}

export type StoreProduct = ProductLite & { store_id: string };
export type StoreDailySales = DailySales & { store_id?: string };
export type StoreAlert = AlertLite & { store_id: string };

export interface StoreSummary {
  store: StoreLite;
  metrics: DashboardMetrics;
  insights: Map<string, ProductInsight>;
  forecastUnits: number;
}

export interface TransferSuggestion {
  productName: string;
  fromStoreId: string;
  fromProductId: string;
  toStoreId: string;
  /** Destination product, if the SKU already exists there. */
  toProductId: string | null;
  quantity: number;
  fromCoverAfter: number;
  toCoverBefore: number;
}

const key = (name: string) => name.trim().toLowerCase();

export function summarizeStores(
  stores: StoreLite[],
  products: StoreProduct[],
  daily: StoreDailySales[],
  alerts: StoreAlert[],
  today: string,
  now: Date = new Date(),
): StoreSummary[] {
  return stores.map((store) => {
    const ps = products.filter((p) => p.store_id === store.id);
    const ids = new Set(ps.map((p) => p.id));
    const ds = daily.filter((d) => ids.has(d.product_id));
    const insights = buildProductInsights(ps, ds, today, now);
    const forecast = buildStoreForecast(ps, ds, insights, today);
    const metrics = computeDashboardMetrics(
      ps,
      ds,
      insights,
      alerts.filter((a) => a.store_id === store.id),
      forecast.accuracy,
      today,
      now,
    );
    return { store, metrics, insights, forecastUnits: forecast.totalUnits };
  });
}

/** Units a store should keep before it can give any away. */
export function retainLevel(p: ProductLite, avgDaily: number): number {
  return Math.max(p.reorder_threshold, Math.ceil(avgDaily * (LEAD_TIME_DAYS + TARGET_COVER_DAYS)));
}

/**
 * Suggest moving surplus stock between stores before buying more.
 * A store "needs" a SKU when it is below threshold or will run out before a
 * purchase order could land. A store can "give" whatever it holds above its
 * own threshold + lead time + a week of demand (expired stock is never moved).
 * Neediest receivers are served first, from the donor with the most surplus.
 */
export function suggestTransfers(
  products: StoreProduct[],
  insights: Map<string, ProductInsight>,
  now: Date = new Date(),
  minQty = 5,
): TransferSuggestion[] {
  const groups = new Map<string, StoreProduct[]>();
  for (const p of products) {
    const k = key(p.name);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }

  const out: TransferSuggestion[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;

    const surplus = new Map<string, number>();
    for (const p of group) {
      const avg = insights.get(p.id)?.avgDaily ?? 0;
      const status = getStockStatus(p, now);
      if (status === "expired") continue;
      const s = p.stock - retainLevel(p, avg);
      if (s >= minQty) surplus.set(p.id, s);
    }
    if (!surplus.size) continue;

    const receivers = group
      .filter((p) => !surplus.has(p.id))
      .map((p) => ({ p, ins: insights.get(p.id) }))
      .filter(({ p, ins }) => p.stock < p.reorder_threshold || (ins?.daysOfCover ?? Infinity) <= LEAD_TIME_DAYS + 1)
      .sort((a, b) => (a.ins?.daysOfCover ?? Infinity) - (b.ins?.daysOfCover ?? Infinity));

    for (const { p: to, ins: toIns } of receivers) {
      let need = suggestOrderQty(to, toIns?.avgDaily ?? 0);
      while (need >= minQty) {
        const donors = group
          .filter((d) => d.store_id !== to.store_id && (surplus.get(d.id) ?? 0) >= minQty)
          .sort((a, b) => (surplus.get(b.id) ?? 0) - (surplus.get(a.id) ?? 0));
        const from = donors[0];
        if (!from) break;
        const qty = Math.min(need, surplus.get(from.id)!);
        surplus.set(from.id, surplus.get(from.id)! - qty);
        need -= qty;
        const fromAvg = insights.get(from.id)?.avgDaily ?? 0;
        out.push({
          productName: from.name,
          fromStoreId: from.store_id,
          fromProductId: from.id,
          toStoreId: to.store_id,
          toProductId: to.id,
          quantity: qty,
          fromCoverAfter: fromAvg > 0 ? (from.stock - qty) / fromAvg : Infinity,
          toCoverBefore: toIns?.daysOfCover ?? Infinity,
        });
      }
    }
  }
  return out.sort((a, b) => a.toCoverBefore - b.toCoverBefore);
}
