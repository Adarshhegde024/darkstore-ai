import { describe, expect, it } from "vitest";
import { daysUntil, getStockStatus, type ProductLite } from "./forecast";

describe("Nightly Alert & Expiry Maintenance", () => {
  it("detects products entering the <= 4 days critical expiry window", () => {
    const now = new Date("2026-11-27T00:00:00Z");

    const expiringIn3Days = "2026-11-30";
    const expiringIn10Days = "2026-12-07";
    const expiredYesterday = "2026-11-26";

    expect(daysUntil(expiringIn3Days, now)).toBe(3);
    expect(daysUntil(expiringIn10Days, now)).toBe(10);
    expect(daysUntil(expiredYesterday, now)).toBe(-1);

    const productExpiring: ProductLite = {
      id: "prod-1",
      name: "Organic Milk 500ml",
      category: "Dairy",
      stock: 20,
      reorder_threshold: 10,
      price: 32,
      expiry_date: expiringIn3Days,
    };

    const productExpired: ProductLite = {
      id: "prod-2",
      name: "Artisan Sourdough",
      category: "Bakery",
      stock: 12,
      reorder_threshold: 5,
      price: 60,
      expiry_date: expiredYesterday,
    };

    const productHealthy: ProductLite = {
      id: "prod-3",
      name: "Basmati Rice 1kg",
      category: "Staples",
      stock: 45,
      reorder_threshold: 15,
      price: 110,
      expiry_date: expiringIn10Days,
    };

    expect(getStockStatus(productExpiring, now)).toBe("expiring");
    expect(getStockStatus(productExpired, now)).toBe("expired");
    expect(getStockStatus(productHealthy, now)).toBe("healthy");
  });

  it("prioritizes critical stock over expiring warnings", () => {
    const now = new Date("2026-11-27T00:00:00Z");
    const productCriticalStock: ProductLite = {
      id: "prod-4",
      name: "Greek Yogurt",
      category: "Dairy",
      stock: 2, // <= 5 is critical
      reorder_threshold: 10,
      price: 40,
      expiry_date: "2026-11-30",
    };
    expect(getStockStatus(productCriticalStock, now)).toBe("critical");
  });
});
