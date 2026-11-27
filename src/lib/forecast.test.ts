import { describe, expect, it } from "vitest";
import {
  addDays,
  backtestAccuracy,
  buildProductInsights,
  buildSeries,
  buildStoreForecast,
  forecastSeries,
  getStockStatus,
  storeDayKey,
  suggestOrderQty,
  weekdayLabel,
  type DailySales,
  type ProductLite,
} from "./forecast";
import { computeDashboardMetrics, computeHealth, healthLabel, pctChange } from "./metrics";

const TODAY = "2026-11-27"; // a Friday

const product = (over: Partial<ProductLite> = {}): ProductLite => ({
  id: "p1",
  name: "Test",
  category: "Snacks",
  stock: 100,
  reorder_threshold: 20,
  price: 10,
  expiry_date: null,
  ...over,
});

/** 28 days of sales: `weekday` units Mon–Fri, `weekend` units Sat/Sun. */
function history(productId: string, weekday: number, weekend: number): DailySales[] {
  return Array.from({ length: 28 }, (_, i) => {
    const day = addDays(TODAY, i - 28);
    const label = weekdayLabel(day);
    const units = label === "Sat" || label === "Sun" ? weekend : weekday;
    return { product_id: productId, day, units, revenue: units * 10 };
  });
}

describe("dates", () => {
  it("adds days across month boundaries", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("buckets instants into the store's (IST) day", () => {
    // 20:00 UTC on the 26th is 01:30 IST on the 27th
    expect(storeDayKey(new Date("2026-11-26T20:00:00Z"))).toBe("2026-11-27");
    expect(weekdayLabel("2026-11-27")).toBe("Fri");
  });
});

describe("buildSeries", () => {
  it("creates a dense, oldest-first series and ignores out-of-range days", () => {
    const rows: DailySales[] = [
      { product_id: "a", day: "2026-11-26", units: 5 },
      { product_id: "b", day: "2026-11-26", units: 2 },
      { product_id: "a", day: "2026-11-24", units: 3 },
      { product_id: "a", day: "2026-11-27", units: 99 }, // today: excluded
    ];
    expect(buildSeries(rows, TODAY, 3)).toEqual([3, 0, 7]);
    expect(buildSeries(rows, TODAY, 3, "a")).toEqual([3, 0, 5]);
  });
});

describe("forecastSeries", () => {
  it("returns zero-confidence zeros with no history", () => {
    const f = forecastSeries([0, 0, 0], TODAY, 3);
    expect(f.map((p) => p.units)).toEqual([0, 0, 0]);
    expect(f.every((p) => p.confidence === 0)).toBe(true);
  });

  it("reproduces a flat series with high confidence", () => {
    const f = forecastSeries(new Array(28).fill(10), TODAY);
    expect(f).toHaveLength(7);
    expect(f.every((p) => p.units === 10)).toBe(true);
    expect(f[0].confidence).toBeGreaterThanOrEqual(95);
    expect(f[0].day).toBe(TODAY);
  });

  it("captures weekly seasonality (weekend lift)", () => {
    const series = buildSeries(history("p1", 10, 20), TODAY, 28);
    const f = forecastSeries(series, TODAY);
    const sat = f.find((p) => p.label === "Sat")!;
    const mon = f.find((p) => p.label === "Mon")!;
    expect(sat.units).toBe(20);
    expect(mon.units).toBe(10);
  });

  it("follows an upward trend", () => {
    const rising = Array.from({ length: 28 }, (_, i) => 10 + i);
    const f = forecastSeries(rising, TODAY);
    expect(f[6].units).toBeGreaterThan(f[0].units);
    expect(f[0].units).toBeGreaterThan(30);
  });
});

describe("backtestAccuracy", () => {
  it("is ~100% for perfectly seasonal data and null without enough history", () => {
    const series = buildSeries(history("p1", 10, 20), TODAY, 28);
    expect(backtestAccuracy(series, TODAY)).toBe(100);
    expect(backtestAccuracy([1, 2, 3], TODAY)).toBeNull();
  });
});

describe("stock status & ordering", () => {
  const now = new Date("2026-11-27T08:00:00Z");

  it("classifies by priority: critical > expired > low > expiring > healthy", () => {
    expect(getStockStatus(product({ stock: 5 }), now)).toBe("critical");
    expect(getStockStatus(product({ expiry_date: "2026-11-01T00:00:00Z" }), now)).toBe("expired");
    expect(getStockStatus(product({ stock: 10 }), now)).toBe("low");
    expect(getStockStatus(product({ expiry_date: "2026-11-30T00:00:00Z" }), now)).toBe("expiring");
    expect(getStockStatus(product(), now)).toBe("healthy");
  });

  it("suggests orders covering lead time + target cover, rounded to 5", () => {
    // avg 10/day → need max(20 + 20, 90) = 90; have 8 → 82 → 85
    expect(suggestOrderQty(product({ stock: 8 }), 10)).toBe(85);
    expect(suggestOrderQty(product({ stock: 500 }), 10)).toBe(0);
    // no sales: just restore the threshold
    expect(suggestOrderQty(product({ stock: 8 }), 0)).toBe(15);
  });

  it("computes days of cover per product", () => {
    const p = product({ stock: 50 });
    const ins = buildProductInsights([p], history("p1", 10, 10), TODAY, now).get("p1")!;
    expect(ins.avgDaily).toBe(10);
    expect(ins.daysOfCover).toBe(5);
    expect(ins.unitsLast7).toBe(70);
    expect(ins.forecast7).toBe(70);
  });
});

describe("store forecast & dashboard metrics", () => {
  const now = new Date("2026-11-27T08:00:00Z");
  const products = [
    product({ id: "a", category: "Snacks", stock: 3 }),
    product({ id: "b", category: "Dairy", stock: 200, reorder_threshold: 50, price: 50 }),
  ];
  const daily = [...history("a", 10, 20), ...history("b", 5, 5)];
  const insights = buildProductInsights(products, daily, TODAY, now);

  it("aggregates the store forecast with weekend lift and top categories", () => {
    const f = buildStoreForecast(products, daily, insights, TODAY);
    expect(f.points).toHaveLength(7);
    expect(f.weekendLiftPct).toBeGreaterThan(50);
    expect(f.topCategories[0].category).toBe("Snacks");
    expect(f.accuracy).toBe(100);
  });

  it("computes headline metrics from real data", () => {
    const m = computeDashboardMetrics(
      products,
      daily,
      insights,
      [
        { id: "1", type: "critical", is_resolved: false },
        { id: "2", type: "low", is_resolved: false },
        { id: "3", type: "low", is_resolved: true },
      ],
      100,
      TODAY,
      now,
    );
    expect(m.skuCount).toBe(2);
    expect(m.belowThreshold).toBe(1);
    expect(m.activeAlerts).toBe(2);
    expect(m.criticalAlerts).toBe(1);
    expect(m.inventoryValue).toBe(3 * 10 + 200 * 50);
    expect(m.unitsWowPct).toBe(0);
    expect(m.health.availability).toBe(50);
  });

  it("scores health and labels it", () => {
    const h = computeHealth(products, insights, null, now);
    expect(h.score).toBeGreaterThan(0);
    expect(h.score).toBeLessThanOrEqual(100);
    expect(healthLabel(90)).toBe("Excellent");
    expect(healthLabel(40)).toBe("Needs attention");
    expect(pctChange(110, 100)).toBe(10);
    expect(pctChange(5, 0)).toBeNull();
  });
});
