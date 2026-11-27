import { describe, it, expect, beforeEach } from "vitest";
import { localDataEngine } from "./localDataEngine";
import { buildProductInsights, buildStoreForecast, storeDayKey } from "./forecast";
import { computeDashboardMetrics } from "./metrics";

describe("localDataEngine Real-Time System", () => {
  beforeEach(() => {
    localDataEngine.resetToDemoData();
  });

  it("loads initial demo dataset with stores, products, channels, and alerts", () => {
    const stores = localDataEngine.getStores();
    expect(stores.length).toBeGreaterThanOrEqual(2);
    expect(stores.map((s) => s.code)).toContain("DS-01");
    expect(stores.map((s) => s.code)).toContain("DS-02");

    const ds01 = stores.find((s) => s.code === "DS-01")!;
    const products = localDataEngine.getProducts(ds01.id);
    expect(products.length).toBe(8);

    const alerts = localDataEngine.getAlerts(ds01.id);
    expect(alerts.length).toBeGreaterThan(0);

    const channels = localDataEngine.getChannels();
    expect(channels.length).toBeGreaterThanOrEqual(5);

    const suppliers = localDataEngine.getSuppliers();
    expect(suppliers.length).toBeGreaterThanOrEqual(5);
  });

  it("records stock adjustments, orders, and sales in real-time", () => {
    const stores = localDataEngine.getStores();
    const ds01 = stores.find((s) => s.code === "DS-01")!;
    const product = localDataEngine.getProducts(ds01.id)[0];
    const initialStock = product.stock;

    // Adjust stock
    const adjusted = localDataEngine.adjustProductStock(product.id, 10, "restock", "Morning test batch");
    expect(adjusted).toBe(initialStock + 10);

    // Record sale
    const afterSale = localDataEngine.recordSale(product.id, 2);
    expect(afterSale).toBe(initialStock + 10 - 2);

    // Orders feed has the entries
    const orders = localDataEngine.getOrders(ds01.id);
    expect(orders.length).toBeGreaterThan(0);
    expect(orders[0].product_id).toBe(product.id);
  });

  it("executes inter-store stock transfers seamlessly", () => {
    const stores = localDataEngine.getStores();
    const ds01 = stores.find((s) => s.code === "DS-01")!;
    const ds02 = stores.find((s) => s.code === "DS-02")!;

    const srcProduct = localDataEngine.getProducts(ds01.id).find((p) => p.stock >= 20)!;
    const initialSrcStock = srcProduct.stock;

    const result = localDataEngine.transferStock(srcProduct.id, ds02.id, 15, "Rebalancing test");
    expect(result.from_stock).toBe(initialSrcStock - 15);
    expect(result.to_stock).toBeGreaterThanOrEqual(15);
  });

  it("runs nightly maintenance sweep and creates execution log", () => {
    const res = localDataEngine.runNightlyMaintenance();
    expect(res.ok).toBe(true);
    expect(res.products_evaluated).toBeGreaterThanOrEqual(16);
    expect(res.active_alerts).toBeGreaterThanOrEqual(1);
    expect(res.duration_ms).toBeGreaterThanOrEqual(0);
  });

  it("supports real-time forecasting and dashboard metrics calculation", () => {
    const stores = localDataEngine.getStores();
    const ds01 = stores.find((s) => s.code === "DS-01")!;
    const products = localDataEngine.getProducts(ds01.id);
    const dailySales = localDataEngine.getDailySales(ds01.id);
    const alerts = localDataEngine.getAlerts(ds01.id);

    expect(dailySales.length).toBeGreaterThanOrEqual(28 * 8);

    const now = new Date();
    const today = storeDayKey(now);
    const insights = buildProductInsights(products, dailySales, today, now);
    expect(insights.size).toBe(products.length);

    const forecast = buildStoreForecast(products, dailySales, insights, today);
    expect(forecast.points.length).toBe(7);
    expect(forecast.totalUnits).toBeGreaterThan(0);
    expect(forecast.accuracy).toBeGreaterThanOrEqual(0.7);

    const metrics = computeDashboardMetrics(
      products,
      dailySales,
      insights,
      alerts,
      forecast.accuracy,
      today,
      now,
    );
    expect(metrics.skuCount).toBe(8);
    expect(metrics.inventoryValue).toBeGreaterThan(0);
    expect(metrics.health.score).toBeGreaterThan(0);
  });

  it("emits events to subscribers on real-time mutations", () => {
    let notified = false;
    const unsub = localDataEngine.subscribe((event) => {
      if (event.entity === "orders" || event.entity === "all") {
        notified = true;
      }
    });

    const stores = localDataEngine.getStores();
    const ds01 = stores.find((s) => s.code === "DS-01")!;
    localDataEngine.simulateLiveOrder(ds01.id);

    expect(notified).toBe(true);
    unsub();
  });
});
