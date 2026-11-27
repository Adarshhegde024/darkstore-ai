import { describe, expect, it } from "vitest";
import {
  swiggyAdapter,
  blinkitAdapter,
  zeptoAdapter,
  genericAdapter,
  parseCredentials,
  adapters,
} from "../../supabase/functions/channel-gateway/lib";

describe("Partner Adapters", () => {
  describe("parseCredentials", () => {
    it("handles strings, objects, and json payloads", () => {
      expect(parseCredentials(undefined)).toEqual({ environment: "sandbox" });
      expect(parseCredentials("raw-api-key")).toEqual({ apiKey: "raw-api-key", environment: "production" });
      expect(parseCredentials({ apiKey: "key-1", environment: "sandbox" })).toEqual({
        apiKey: "key-1",
        environment: "sandbox",
      });
      expect(
        parseCredentials(JSON.stringify({ apiKey: "json-key", merchantId: "M-1", environment: "production" })),
      ).toEqual({
        apiKey: "json-key",
        merchantId: "M-1",
        environment: "production",
      });
    });
  });

  describe("Swiggy Instamart Adapter", () => {
    it("parses native Swiggy webhook format", () => {
      const payload = {
        outlet_id: "SW-BLR-01",
        order_id: "SWIGGY-12345",
        order_status: "PLACED",
        customer: { delivery_area: "Koramangala 4th Block" },
        cart: {
          items: [
            { item_id: "SKU-MILK-1", quantity: 2, price: 34 },
            { item_id: "SKU-BREAD-2", quantity: 1, price: 45 },
          ],
        },
      };

      const event = swiggyAdapter.parse(payload);
      expect(event.type).toBe("order.created");
      if (event.type === "order.created") {
        expect(event.externalOrderId).toBe("SWIGGY-12345");
        expect(event.storeCode).toBe("SW-BLR-01");
        expect(event.customerArea).toBe("Koramangala 4th Block");
        expect(event.items).toHaveLength(2);
        expect(event.items[0]).toEqual({ sku: "SKU-MILK-1", quantity: 2, unitPrice: 34 });
      }
    });

    it("parses Swiggy cancellation format", () => {
      const payload = {
        outlet_id: "SW-BLR-01",
        order_id: "SWIGGY-12345",
        order_status: "CANCELLED",
      };
      const event = swiggyAdapter.parse(payload);
      expect(event).toEqual({ type: "order.cancelled", externalOrderId: "SWIGGY-12345" });
    });

    it("falls back to generic DarkStore format seamlessly", () => {
      const payload = {
        event: "order.created",
        order_id: "SW-GEN-1",
        store_code: "DS-01",
        items: [{ sku: "SKU-1", quantity: 2, unit_price: 20 }],
      };
      const event = swiggyAdapter.parse(payload);
      expect(event.type).toBe("order.created");
    });
  });

  describe("Blinkit (Zomato) Adapter", () => {
    it("parses native Blinkit merchant webhook payload", () => {
      const payload = {
        merchant_store_id: "BLK-INDR-02",
        order_reference_id: "BLK-ORD-9021",
        event_type: "ORDER_CREATED",
        delivery_address: { locality: "Indiranagar 100ft Rd" },
        line_items: [{ merchant_sku: "UPC-EGGS-12", count: 1, price: 90 }],
      };

      const event = blinkitAdapter.parse(payload);
      expect(event.type).toBe("order.created");
      if (event.type === "order.created") {
        expect(event.externalOrderId).toBe("BLK-ORD-9021");
        expect(event.storeCode).toBe("BLK-INDR-02");
        expect(event.customerArea).toBe("Indiranagar 100ft Rd");
        expect(event.items[0]).toEqual({ sku: "UPC-EGGS-12", quantity: 1, unitPrice: 90 });
      }
    });
  });

  describe("Zepto Adapter", () => {
    it("parses native Zepto seller webhook payload", () => {
      const payload = {
        darkstore_code: "ZEP-HSR-01",
        orderId: "ZEPTO-77812",
        status: "CREATED",
        customerArea: "Sector 2 HSR",
        orderDetails: {
          skus: [{ skuId: "ZEP-CHIPS-1", qty: 3, mrp: 20 }],
        },
      };

      const event = zeptoAdapter.parse(payload);
      expect(event.type).toBe("order.created");
      if (event.type === "order.created") {
        expect(event.externalOrderId).toBe("ZEPTO-77812");
        expect(event.storeCode).toBe("ZEP-HSR-01");
        expect(event.customerArea).toBe("Sector 2 HSR");
        expect(event.items[0]).toEqual({ sku: "ZEP-CHIPS-1", quantity: 3, unitPrice: 20 });
      }
    });
  });

  describe("Adapter Registration & Test Connection", () => {
    it("has all quick commerce platforms registered", () => {
      expect(adapters.swiggy_instamart).toBeDefined();
      expect(adapters.blinkit).toBeDefined();
      expect(adapters.zepto).toBeDefined();
      expect(adapters.flipkart_minutes).toBeDefined();
      expect(adapters.amazon_now).toBeDefined();
      expect(adapters.bigbasket).toBeDefined();
    });

    it("verifies credentials in testConnection", async () => {
      const missingRes = await swiggyAdapter.testConnection?.({ environment: "sandbox" });
      expect(missingRes?.ok).toBe(false);

      const validRes = await swiggyAdapter.testConnection?.({ apiKey: "live-token-123", environment: "production" });
      expect(validRes?.ok).toBe(true);
      expect(validRes?.latencyMs).toBeGreaterThan(0);
    });
  });
});
