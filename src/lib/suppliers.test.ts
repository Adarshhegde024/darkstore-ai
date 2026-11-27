import { describe, expect, it } from "vitest";

interface SupplierLite {
  id: string;
  name: string;
  lead_time_days: number;
  min_order_qty: number;
}

function calculatePurchaseOrder(
  suggestedQty: number,
  supplier: SupplierLite,
  costPrice: number,
  orderDate: Date = new Date("2026-11-27T10:00:00Z"),
) {
  // Enforce Supplier MOQ
  const finalQty = Math.max(suggestedQty, supplier.min_order_qty);

  // Calculate delivery date based on supplier turnaround
  const deliveryDate = new Date(orderDate.getTime() + supplier.lead_time_days * 86_400_000);
  const deliveryDateString = deliveryDate.toISOString().slice(0, 10);

  const totalCost = Math.round(finalQty * costPrice * 100) / 100;
  const moqEnforced = finalQty > suggestedQty;

  return {
    quantity: finalQty,
    expectedDeliveryDate: deliveryDateString,
    totalCost,
    moqEnforced,
  };
}

describe("Supplier Catalog & MOQ Enforcement", () => {
  const amulDairy: SupplierLite = {
    id: "sup-1",
    name: "Amul Fresh Dairy",
    lead_time_days: 1,
    min_order_qty: 20,
  };

  const fortuneAgro: SupplierLite = {
    id: "sup-2",
    name: "Fortune Agro Hub",
    lead_time_days: 3,
    min_order_qty: 15,
  };

  it("enforces supplier MOQ when demand is below vendor threshold", () => {
    const po = calculatePurchaseOrder(8, amulDairy, 28);
    expect(po.quantity).toBe(20); // Scaled up to MOQ
    expect(po.moqEnforced).toBe(true);
    expect(po.expectedDeliveryDate).toBe("2026-11-28"); // 1 day lead time
    expect(po.totalCost).toBe(560); // 20 * 28
  });

  it("preserves AI suggested quantity when above supplier MOQ", () => {
    const po = calculatePurchaseOrder(35, amulDairy, 28);
    expect(po.quantity).toBe(35);
    expect(po.moqEnforced).toBe(false);
    expect(po.totalCost).toBe(980); // 35 * 28
  });

  it("correctly offsets delivery date for multi-day lead times", () => {
    const po = calculatePurchaseOrder(25, fortuneAgro, 85);
    expect(po.quantity).toBe(25);
    expect(po.expectedDeliveryDate).toBe("2026-11-30"); // 3 days lead time
    expect(po.totalCost).toBe(2125); // 25 * 85
  });
});
