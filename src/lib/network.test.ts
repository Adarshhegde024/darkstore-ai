import { describe, expect, it } from "vitest";
import { addDays, buildProductInsights, type DailySales } from "./forecast";
import { retainLevel, suggestTransfers, summarizeStores, type StoreProduct } from "./network";

const TODAY = "2026-11-27";
const now = new Date("2026-11-27T08:00:00Z");

const sp = (over: Partial<StoreProduct>): StoreProduct => ({
  id: "x",
  store_id: "A",
  name: "Red Bull 250ml",
  category: "Beverages",
  stock: 100,
  reorder_threshold: 15,
  price: 125,
  expiry_date: null,
  ...over,
});

const flat = (productId: string, units: number): DailySales[] =>
  Array.from({ length: 28 }, (_, i) => ({ product_id: productId, day: addDays(TODAY, i - 28), units }));

describe("suggestTransfers", () => {
  it("moves surplus from a slow store to a store about to run out", () => {
    const products = [
      sp({ id: "a1", store_id: "A", stock: 5 }), // 10/day → 0.5 days cover
      sp({ id: "b1", store_id: "B", stock: 140 }), // 4/day → keep max(15, 36) = 36 → surplus 104
    ];
    const insights = buildProductInsights(products, [...flat("a1", 10), ...flat("b1", 4)], TODAY, now);
    const s = suggestTransfers(products, insights, now);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ fromStoreId: "B", toStoreId: "A", fromProductId: "b1", toProductId: "a1" });
    // Receiver need: max(15+20, 90) − 5 = 85
    expect(s[0].quantity).toBe(85);
    expect(retainLevel(products[1], 4)).toBe(36);
  });

  it("caps the quantity at the donor's surplus and never takes from expired stock", () => {
    const products = [
      sp({ id: "a1", store_id: "A", stock: 5 }),
      sp({ id: "b1", store_id: "B", stock: 50 }), // keep 36 → surplus 14
      sp({ id: "c1", store_id: "C", stock: 500, expiry_date: "2026-11-01T00:00:00Z" }),
    ];
    const insights = buildProductInsights(products, [...flat("a1", 10), ...flat("b1", 4), ...flat("c1", 1)], TODAY, now);
    const s = suggestTransfers(products, insights, now);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ fromStoreId: "B", quantity: 14 });
  });

  it("matches SKUs by name across stores (case-insensitive) and ignores single-store SKUs", () => {
    const products = [
      sp({ id: "a1", store_id: "A", stock: 2, name: "Amul Milk 1L" }),
      sp({ id: "b1", store_id: "B", stock: 300, name: "amul milk 1l " }),
      sp({ id: "a2", store_id: "A", stock: 0, name: "Only Here" }),
    ];
    const insights = buildProductInsights(products, [...flat("a1", 5), ...flat("b1", 5)], TODAY, now);
    const s = suggestTransfers(products, insights, now);
    expect(s.map((t) => t.fromProductId)).toEqual(["b1"]);
  });

  it("suggests nothing when every store is healthy", () => {
    const products = [sp({ id: "a1", store_id: "A", stock: 200 }), sp({ id: "b1", store_id: "B", stock: 200 })];
    const insights = buildProductInsights(products, [...flat("a1", 5), ...flat("b1", 5)], TODAY, now);
    expect(suggestTransfers(products, insights, now)).toEqual([]);
  });
});

describe("summarizeStores", () => {
  it("computes KPIs per store from only that store's data", () => {
    const products = [sp({ id: "a1", store_id: "A", stock: 5 }), sp({ id: "b1", store_id: "B", stock: 140 })];
    const daily = [...flat("a1", 10), ...flat("b1", 4)];
    const [a, b] = summarizeStores(
      [{ id: "A", code: "DS-01", name: "A" }, { id: "B", code: "DS-02", name: "B" }],
      products,
      daily,
      [{ id: "1", type: "critical", is_resolved: false, store_id: "A" }],
      TODAY,
      now,
    );
    expect(a.metrics.unitsLast7).toBe(70);
    expect(b.metrics.unitsLast7).toBe(28);
    expect(a.metrics.activeAlerts).toBe(1);
    expect(b.metrics.activeAlerts).toBe(0);
    expect(a.metrics.inventoryValue).toBe(5 * 125);
  });
});
