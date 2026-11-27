import { addDays, storeDayKey, isWeekend } from "./forecast";
import type { Tables } from "@/integrations/supabase/types";

export type Store = Tables<"stores">;
export type Product = Tables<"products">;
export type Alert = Tables<"alerts"> & { products?: Pick<Product, "id" | "name" | "stock"> | null };
export type Order = Tables<"orders"> & { products?: Pick<Product, "id" | "name"> | null };
export type Channel = Tables<"channels">;
export type StoreChannel = Tables<"store_channels">;
export type ChannelListing = Tables<"channel_listings">;
export type ChannelOrder = Tables<"channel_orders"> & {
  channel_order_items?: Tables<"channel_order_items">[];
};
export type ChannelEvent = Tables<"channel_events">;
export type DailySalesRow = {
  product_id: string;
  day: string;
  units: number;
  revenue: number;
  store_id: string;
};
export type DailyChannelSalesRow = {
  channel_id: string;
  day: string;
  units: number;
  revenue: number;
  store_id: string;
};

export interface Supplier {
  id: string;
  code: string;
  name: string;
  category: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  lead_time_days: number;
  min_order_qty: number;
  min_order_value: number;
  payment_terms: string;
  is_active: boolean;
}

export interface MaintenanceLog {
  id: string;
  job_name: string;
  status: "success" | "warning" | "error";
  products_evaluated: number;
  active_alerts: number;
  cleaned_old_alerts: number;
  duration_ms: number;
  error_message: string | null;
  executed_at: string;
}

export type DataChangeEvent = {
  entity: "stores" | "products" | "alerts" | "orders" | "sales" | "channels" | "listings" | "suppliers" | "all";
  storeId?: string;
  timestamp: number;
};

type Listener = (event: DataChangeEvent) => void;

const DB_KEY = "darkstore_local_db_v1";

interface DatabaseSchema {
  stores: Store[];
  products: Product[];
  alerts: Alert[];
  orders: Order[];
  channels: Channel[];
  storeChannels: StoreChannel[];
  channelListings: ChannelListing[];
  channelOrders: ChannelOrder[];
  channelEvents: ChannelEvent[];
  dailySales: DailySalesRow[];
  dailyChannelSales: DailyChannelSalesRow[];
  suppliers: Supplier[];
  maintenanceLogs: MaintenanceLog[];
}

// -----------------------------------------------------------------------------
// Initial Seed Data Generator
// -----------------------------------------------------------------------------

function generateInitialSeed(): DatabaseSchema {
  const now = new Date();
  const today = storeDayKey(now);
  const nowIso = now.toISOString();

  // Stores
  const stores: Store[] = [
    {
      id: "11111111-1111-1111-1111-111111111111",
      code: "DS-01",
      name: "Koramangala Dark Store",
      city: "Bengaluru",
      created_at: new Date(Date.now() - 30 * 86400000).toISOString(),
    },
    {
      id: "22222222-2222-2222-2222-222222222222",
      code: "DS-02",
      name: "Indiranagar Dark Store",
      city: "Bengaluru",
      created_at: new Date(Date.now() - 25 * 86400000).toISOString(),
    },
  ];

  // Expiry date 3 days in future for bread
  const breadExpiry = new Date(Date.now() + 3 * 86400000).toISOString();

  // Products
  const products: Product[] = [
    // DS-01 Products
    {
      id: "p1-01",
      store_id: stores[0].id,
      name: "Amul Milk 1L",
      category: "Dairy",
      price: 62.0,
      stock: 124,
      reorder_threshold: 50,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-02",
      store_id: stores[0].id,
      name: "Lays Classic 52g",
      category: "Snacks",
      price: 20.0,
      stock: 8,
      reorder_threshold: 20,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-03",
      store_id: stores[0].id,
      name: "Coca Cola 750ml",
      category: "Beverages",
      price: 40.0,
      stock: 245,
      reorder_threshold: 100,
      demand_level: "medium",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-04",
      store_id: stores[0].id,
      name: "Britannia Bread",
      category: "Bakery",
      price: 35.0,
      stock: 32,
      reorder_threshold: 25,
      demand_level: "high",
      expiry_date: breadExpiry,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-05",
      store_id: stores[0].id,
      name: "Tata Salt 1kg",
      category: "Grocery",
      price: 25.0,
      stock: 156,
      reorder_threshold: 30,
      demand_level: "low",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-06",
      store_id: stores[0].id,
      name: "Red Bull 250ml",
      category: "Beverages",
      price: 125.0,
      stock: 5,
      reorder_threshold: 15,
      demand_level: "medium",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-07",
      store_id: stores[0].id,
      name: "Parle-G 376g",
      category: "Snacks",
      price: 45.0,
      stock: 89,
      reorder_threshold: 40,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p1-08",
      store_id: stores[0].id,
      name: "Haldiram Bhujia",
      category: "Snacks",
      price: 55.0,
      stock: 15,
      reorder_threshold: 25,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },

    // DS-02 Products (Complementary inventory profile)
    {
      id: "p2-01",
      store_id: stores[1].id,
      name: "Amul Milk 1L",
      category: "Dairy",
      price: 62.0,
      stock: 18,
      reorder_threshold: 50,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-02",
      store_id: stores[1].id,
      name: "Lays Classic 52g",
      category: "Snacks",
      price: 20.0,
      stock: 160,
      reorder_threshold: 20,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-03",
      store_id: stores[1].id,
      name: "Coca Cola 750ml",
      category: "Beverages",
      price: 40.0,
      stock: 60,
      reorder_threshold: 100,
      demand_level: "medium",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-04",
      store_id: stores[1].id,
      name: "Britannia Bread",
      category: "Bakery",
      price: 35.0,
      stock: 45,
      reorder_threshold: 25,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-05",
      store_id: stores[1].id,
      name: "Tata Salt 1kg",
      category: "Grocery",
      price: 25.0,
      stock: 70,
      reorder_threshold: 30,
      demand_level: "low",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-06",
      store_id: stores[1].id,
      name: "Red Bull 250ml",
      category: "Beverages",
      price: 125.0,
      stock: 140,
      reorder_threshold: 15,
      demand_level: "medium",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-07",
      store_id: stores[1].id,
      name: "Parle-G 376g",
      category: "Snacks",
      price: 45.0,
      stock: 30,
      reorder_threshold: 40,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "p2-08",
      store_id: stores[1].id,
      name: "Haldiram Bhujia",
      category: "Snacks",
      price: 55.0,
      stock: 130,
      reorder_threshold: 25,
      demand_level: "high",
      expiry_date: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  // Alerts
  const alerts: Alert[] = [
    {
      id: "alt-01",
      store_id: stores[0].id,
      product_id: "p1-06",
      type: "low_stock",
      title: "Critical Low Stock",
      message: "Red Bull 250ml is at 5 units (below threshold 15). Stockout imminent.",
      action_type: "reorder",
      is_resolved: false,
      created_at: new Date(Date.now() - 4 * 3600000).toISOString(),
      products: { id: "p1-06", name: "Red Bull 250ml", stock: 5 },
    },
    {
      id: "alt-02",
      store_id: stores[0].id,
      product_id: "p1-02",
      type: "low_stock",
      title: "Reorder Required",
      message: "Lays Classic 52g is at 8 units (reorder threshold 20).",
      action_type: "reorder",
      is_resolved: false,
      created_at: new Date(Date.now() - 8 * 3600000).toISOString(),
      products: { id: "p1-02", name: "Lays Classic 52g", stock: 8 },
    },
    {
      id: "alt-03",
      store_id: stores[0].id,
      product_id: "p1-08",
      type: "low_stock",
      title: "Low Inventory Alert",
      message: "Haldiram Bhujia stock is 15 (reorder threshold 25).",
      action_type: "reorder",
      is_resolved: false,
      created_at: new Date(Date.now() - 14 * 3600000).toISOString(),
      products: { id: "p1-08", name: "Haldiram Bhujia", stock: 15 },
    },
    {
      id: "alt-04",
      store_id: stores[0].id,
      product_id: "p1-04",
      type: "expiring_soon",
      title: "Near Expiry Warning",
      message: "Britannia Bread batch expiring in 3 days. Recommend promotional push.",
      action_type: "discount",
      is_resolved: false,
      created_at: new Date(Date.now() - 20 * 3600000).toISOString(),
      products: { id: "p1-04", name: "Britannia Bread", stock: 32 },
    },
    {
      id: "alt-05",
      store_id: stores[1].id,
      product_id: "p2-01",
      type: "low_stock",
      title: "Reorder Required",
      message: "Amul Milk 1L at 18 units in Indiranagar (below threshold 50).",
      action_type: "reorder",
      is_resolved: false,
      created_at: new Date(Date.now() - 6 * 3600000).toISOString(),
      products: { id: "p2-01", name: "Amul Milk 1L", stock: 18 },
    },
  ];

  // Purchase Orders & Movement Orders
  const orders: Order[] = [
    {
      id: "ord-01",
      store_id: stores[0].id,
      product_id: "p1-06",
      quantity: 50,
      order_type: "generated",
      status: "pending",
      notes: "Auto-generated replenishment: Red Bull 250ml (Supplier: Nestle/Beverage Hub)",
      created_at: new Date(Date.now() - 2 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 2 * 3600000).toISOString(),
      products: { id: "p1-06", name: "Red Bull 250ml" },
    },
    {
      id: "ord-02",
      store_id: stores[0].id,
      product_id: "p1-02",
      quantity: 60,
      order_type: "generated",
      status: "pending",
      notes: "Supplier order: ITC Foods / Pepsico distributor",
      created_at: new Date(Date.now() - 5 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 5 * 3600000).toISOString(),
      products: { id: "p1-02", name: "Lays Classic 52g" },
    },
    {
      id: "ord-03",
      store_id: stores[0].id,
      product_id: "p1-01",
      quantity: 100,
      order_type: "restock",
      status: "completed",
      notes: "Daily morning dairy delivery batch",
      created_at: new Date(Date.now() - 28 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 24 * 3600000).toISOString(),
      products: { id: "p1-01", name: "Amul Milk 1L" },
    },
    {
      id: "ord-04",
      store_id: stores[0].id,
      product_id: "p1-03",
      quantity: 80,
      order_type: "restock",
      status: "completed",
      notes: "Beverage distributor truck delivery",
      created_at: new Date(Date.now() - 48 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 46 * 3600000).toISOString(),
      products: { id: "p1-03", name: "Coca Cola 750ml" },
    },
  ];

  // Channels
  const channels: Channel[] = [
    {
      id: "chan-blinkit",
      code: "blinkit",
      name: "Blinkit",
      kind: "quick_commerce",
      color: "#FACC15", // yellow
      commission_pct: 14.5,
      sla_minutes: 10,
      is_active: true,
      created_at: nowIso,
    },
    {
      id: "chan-swiggy",
      code: "swiggy",
      name: "Swiggy Instamart",
      kind: "quick_commerce",
      color: "#F97316", // orange
      commission_pct: 15.0,
      sla_minutes: 12,
      is_active: true,
      created_at: nowIso,
    },
    {
      id: "chan-zepto",
      code: "zepto",
      name: "Zepto",
      kind: "quick_commerce",
      color: "#A855F7", // purple
      commission_pct: 16.0,
      sla_minutes: 10,
      is_active: true,
      created_at: nowIso,
    },
    {
      id: "chan-flipkart",
      code: "flipkart",
      name: "Flipkart Minutes",
      kind: "quick_commerce",
      color: "#3B82F6", // blue
      commission_pct: 13.0,
      sla_minutes: 15,
      is_active: true,
      created_at: nowIso,
    },
    {
      id: "chan-bigbasket",
      code: "bigbasket",
      name: "BigBasket Now",
      kind: "marketplace",
      color: "#10B981", // green
      commission_pct: 12.0,
      sla_minutes: 20,
      is_active: true,
      created_at: nowIso,
    },
    {
      id: "chan-amazon",
      code: "amazon",
      name: "Amazon Fresh",
      kind: "marketplace",
      color: "#06B6D4", // cyan
      commission_pct: 12.5,
      sla_minutes: 30,
      is_active: true,
      created_at: nowIso,
    },
    {
      id: "chan-direct",
      code: "direct",
      name: "Direct Storefront",
      kind: "direct",
      color: "#6366F1", // indigo
      commission_pct: 0.0,
      sla_minutes: 15,
      is_active: true,
      created_at: nowIso,
    },
  ];

  // Store Channels
  const storeChannels: StoreChannel[] = [];
  stores.forEach((store) => {
    channels.forEach((channel) => {
      storeChannels.push({
        id: `sc-${store.code}-${channel.code}`,
        store_id: store.id,
        channel_id: channel.id,
        is_enabled: true,
        updated_at: nowIso,
      });
    });
  });

  // Channel Listings
  const channelListings: ChannelListing[] = [];
  products.forEach((product) => {
    channels.forEach((channel) => {
      channelListings.push({
        id: `lst-${product.id}-${channel.code}`,
        store_id: product.store_id,
        channel_id: channel.id,
        product_id: product.id,
        channel_sku: `${channel.code.toUpperCase()}-${product.name.replace(/\s+/g, "").toUpperCase()}`,
        channel_price: product.price,
        sync_status: product.stock > 0 ? "synced" : "out_of_stock",
        last_synced_at: nowIso,
      });
    });
  });

  // Channel Orders
  const channelOrders: ChannelOrder[] = [
    {
      id: "co-101",
      store_id: stores[0].id,
      channel_id: "chan-blinkit",
      channel_order_id: "BK-8921-9482",
      customer_name: "Rahul Sharma",
      delivery_address: "Flat 402, Oakwood Apt, Koramangala 4th Block",
      status: "delivered",
      item_count: 3,
      total_amount: 182.0,
      placed_at: new Date(Date.now() - 25 * 60000).toISOString(),
      channel_order_items: [
        {
          id: "coi-101-1",
          channel_order_id: "co-101",
          product_id: "p1-01",
          quantity: 2,
          unit_price: 62.0,
          total_price: 124.0,
        },
        {
          id: "coi-101-2",
          channel_order_id: "co-101",
          product_id: "p1-04",
          quantity: 1,
          unit_price: 35.0,
          total_price: 35.0,
        },
      ],
    },
    {
      id: "co-102",
      store_id: stores[0].id,
      channel_id: "chan-swiggy",
      channel_order_id: "SW-4328-1120",
      customer_name: "Ananya Iyer",
      delivery_address: "House #18, 5th Cross, Koramangala 6th Block",
      status: "dispatched",
      item_count: 2,
      total_amount: 165.0,
      placed_at: new Date(Date.now() - 12 * 60000).toISOString(),
      channel_order_items: [
        {
          id: "coi-102-1",
          channel_order_id: "co-102",
          product_id: "p1-06",
          quantity: 1,
          unit_price: 125.0,
          total_price: 125.0,
        },
        {
          id: "coi-102-2",
          channel_order_id: "co-102",
          product_id: "p1-03",
          quantity: 1,
          unit_price: 40.0,
          total_price: 40.0,
        },
      ],
    },
    {
      id: "co-103",
      store_id: stores[0].id,
      channel_id: "chan-zepto",
      channel_order_id: "ZP-5541-0098",
      customer_name: "Vikram Malhotra",
      delivery_address: "Villa 12, Ferns Paradise, Outer Ring Road",
      status: "picking",
      item_count: 4,
      total_amount: 195.0,
      placed_at: new Date(Date.now() - 4 * 60000).toISOString(),
      channel_order_items: [
        {
          id: "coi-103-1",
          channel_order_id: "co-103",
          product_id: "p1-02",
          quantity: 2,
          unit_price: 20.0,
          total_price: 40.0,
        },
        {
          id: "coi-103-2",
          channel_order_id: "co-103",
          product_id: "p1-07",
          quantity: 1,
          unit_price: 45.0,
          total_price: 45.0,
        },
        {
          id: "coi-103-3",
          channel_order_id: "co-103",
          product_id: "p1-08",
          quantity: 2,
          unit_price: 55.0,
          total_price: 110.0,
        },
      ],
    },
  ];

  // Channel Events
  const channelEvents: ChannelEvent[] = [
    {
      id: "evt-01",
      store_id: stores[0].id,
      channel_id: "chan-zepto",
      event_type: "order.received",
      message: "New order ZP-5541-0098 (₹195.00) assigned to Picker Bay 3",
      payload: { order_id: "ZP-5541-0098", items: 4 },
      created_at: new Date(Date.now() - 4 * 60000).toISOString(),
    },
    {
      id: "evt-02",
      store_id: stores[0].id,
      channel_id: "chan-swiggy",
      event_type: "order.dispatched",
      message: "Order SW-4328-1120 picked up by delivery partner",
      payload: { rider: "Suresh K." },
      created_at: new Date(Date.now() - 11 * 60000).toISOString(),
    },
    {
      id: "evt-03",
      store_id: stores[0].id,
      channel_id: "chan-blinkit",
      event_type: "inventory.synced",
      message: "Stock sync pushed: 8 SKUs updated across partner catalog",
      payload: { updated_count: 8 },
      created_at: new Date(Date.now() - 18 * 60000).toISOString(),
    },
    {
      id: "evt-04",
      store_id: stores[0].id,
      channel_id: "chan-blinkit",
      event_type: "order.delivered",
      message: "Order BK-8921-9482 successfully delivered in 9 mins 14s",
      payload: { delivery_time_seconds: 554 },
      created_at: new Date(Date.now() - 25 * 60000).toISOString(),
    },
  ];

  // Daily Sales Generation (28 days of history for each product)
  const dailySales: DailySalesRow[] = [];
  const baseRates: Record<string, { meanUnits: number; weekendMultiplier: number }> = {
    "Amul Milk 1L": { meanUnits: 28, weekendMultiplier: 1.25 },
    "Lays Classic 52g": { meanUnits: 22, weekendMultiplier: 1.6 },
    "Coca Cola 750ml": { meanUnits: 24, weekendMultiplier: 1.5 },
    "Britannia Bread": { meanUnits: 18, weekendMultiplier: 1.3 },
    "Tata Salt 1kg": { meanUnits: 12, weekendMultiplier: 1.05 },
    "Red Bull 250ml": { meanUnits: 14, weekendMultiplier: 1.7 },
    "Parle-G 376g": { meanUnits: 20, weekendMultiplier: 1.3 },
    "Haldiram Bhujia": { meanUnits: 16, weekendMultiplier: 1.5 },
  };

  for (let offset = -28; offset <= 0; offset++) {
    const day = addDays(today, offset);
    const isWknd = isWeekend(day);

    products.forEach((product) => {
      const config = baseRates[product.name] || { meanUnits: 15, weekendMultiplier: 1.2 };
      // Stable pseudo-random variation based on day and product name hash
      const hash = Math.abs(
        (day.split("").reduce((acc, c) => acc * 31 + c.charCodeAt(0), 7) +
          product.id.charCodeAt(product.id.length - 1) * 17) %
          100,
      );
      const variation = (hash - 50) / 100; // -0.5 to +0.5
      const mult = isWknd ? config.weekendMultiplier : 1.0;
      const rawUnits = Math.round(config.meanUnits * mult * (1 + variation * 0.3));
      const units = Math.max(2, rawUnits);
      const revenue = Math.round(units * product.price * 100) / 100;

      dailySales.push({
        product_id: product.id,
        store_id: product.store_id,
        day,
        units,
        revenue,
      });
    });
  }

  // Daily Channel Sales (14 days)
  const dailyChannelSales: DailyChannelSalesRow[] = [];
  for (let offset = -14; offset <= 0; offset++) {
    const day = addDays(today, offset);
    stores.forEach((store) => {
      channels.forEach((channel, cIdx) => {
        const weight = [0.28, 0.25, 0.18, 0.12, 0.08, 0.05, 0.04][cIdx] || 0.1;
        const totalUnits = Math.round(140 * weight * (isWeekend(day) ? 1.35 : 1.0));
        const totalRevenue = totalUnits * 48.5;
        dailyChannelSales.push({
          channel_id: channel.id,
          store_id: store.id,
          day,
          units: totalUnits,
          revenue: Math.round(totalRevenue),
        });
      });
    });
  }

  // Suppliers
  const suppliers: Supplier[] = [
    {
      id: "00000000-0000-0000-0001-000000000001",
      code: "SUP-AMUL-01",
      name: "Amul Fresh Dairy Co-operative",
      category: "Dairy",
      lead_time_days: 1,
      min_order_qty: 20,
      min_order_value: 1000,
      payment_terms: "Net 7",
      contact_person: "Ramesh Patel",
      email: "orders@amuldairy.in",
      phone: "+91 98200 12345",
      is_active: true,
    },
    {
      id: "00000000-0000-0000-0001-000000000002",
      code: "SUP-BRIT-02",
      name: "Britannia Bakery & Bread Hub",
      category: "Bakery",
      lead_time_days: 1,
      min_order_qty: 15,
      min_order_value: 600,
      payment_terms: "Net 7",
      contact_person: "Sunil Thomas",
      email: "dispatch@britannia-dist.in",
      phone: "+91 98450 23456",
      is_active: true,
    },
    {
      id: "00000000-0000-0000-0001-000000000003",
      code: "SUP-NESTLE-03",
      name: "Nestle India Distribution",
      category: "Beverages",
      lead_time_days: 2,
      min_order_qty: 24,
      min_order_value: 2500,
      payment_terms: "Net 15",
      contact_person: "Kavita Menon",
      email: "sales@nestledist.com",
      phone: "+91 99100 34567",
      is_active: true,
    },
    {
      id: "00000000-0000-0000-0001-000000000004",
      code: "SUP-ITC-04",
      name: "ITC Foods & Savory Logistics",
      category: "Snacks",
      lead_time_days: 2,
      min_order_qty: 20,
      min_order_value: 1500,
      payment_terms: "Net 15",
      contact_person: "Deepak Verma",
      email: "orders@itcfoods.in",
      phone: "+91 97230 45678",
      is_active: true,
    },
    {
      id: "00000000-0000-0000-0001-000000000005",
      code: "SUP-FORTUNE-05",
      name: "Fortune Agri & Staples Hub",
      category: "Staples",
      lead_time_days: 3,
      min_order_qty: 10,
      min_order_value: 3000,
      payment_terms: "Net 30",
      contact_person: "Anand Kulkarni",
      email: "supply@fortuneagro.in",
      phone: "+91 98900 56789",
      is_active: true,
    },
    {
      id: "00000000-0000-0000-0001-000000000006",
      code: "SUP-HUL-06",
      name: "Hindustan Unilever Direct FMCG",
      category: "Personal Care",
      lead_time_days: 2,
      min_order_qty: 12,
      min_order_value: 2000,
      payment_terms: "Net 21",
      contact_person: "Priya Deshmukh",
      email: "fmcg@hulsupply.in",
      phone: "+91 98110 67890",
      is_active: true,
    },
  ];

  const maintenanceLogs: MaintenanceLog[] = [
    {
      id: "log-init-01",
      job_name: "nightly_expiry_and_alerts_sweep",
      status: "success",
      products_evaluated: products.length,
      active_alerts: alerts.length,
      cleaned_old_alerts: 0,
      duration_ms: 42,
      error_message: null,
      executed_at: new Date(Date.now() - 15 * 3600000).toISOString(),
    },
  ];

  return {
    stores,
    products,
    alerts,
    orders,
    channels,
    storeChannels,
    channelListings,
    channelOrders,
    channelEvents,
    dailySales,
    dailyChannelSales,
    suppliers,
    maintenanceLogs,
  };
}

// -----------------------------------------------------------------------------
// Local Data Engine Singleton Class
// -----------------------------------------------------------------------------

class LocalDataEngine {
  private db: DatabaseSchema;
  private listeners = new Set<Listener>();
  private simulationTimer: ReturnType<typeof setInterval> | null = null;
  private simulationActive = true;

  constructor() {
    this.db = this.loadFromStorage();
    if (typeof window !== "undefined") {
      this.startSimulation(20_000); // Live simulated order every 20 seconds
    }
  }

  private loadFromStorage(): DatabaseSchema {
    if (typeof window === "undefined") {
      return generateInitialSeed();
    }
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.stores) && parsed.stores.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn("Error parsing local database from localStorage, initializing seed:", e);
    }
    const seed = generateInitialSeed();
    this.saveToStorage(seed);
    return seed;
  }

  private saveToStorage(state = this.db) {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Failed to persist local database to localStorage:", e);
    }
  }

  private emit(entity: DataChangeEvent["entity"], storeId?: string) {
    const event: DataChangeEvent = { entity, storeId, timestamp: Date.now() };
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (err) {
        console.error("Error in localDataEngine listener:", err);
      }
    });
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public resetToDemoData() {
    this.db = generateInitialSeed();
    this.saveToStorage();
    this.emit("all");
  }

  // ---------------------------------------------------------------------------
  // Stores
  // ---------------------------------------------------------------------------

  public getStores(): Store[] {
    return [...this.db.stores];
  }

  public getStoreByCode(code: string): Store | null {
    return this.db.stores.find((s) => s.code.toLowerCase() === code.toLowerCase()) ?? null;
  }

  public createStore(code: string, name: string, city?: string): string {
    const trimmedCode = code.trim().toUpperCase();
    if (this.db.stores.some((s) => s.code === trimmedCode)) {
      throw new Error(`Store code ${trimmedCode} already exists`);
    }
    const newStore: Store = {
      id: crypto.randomUUID ? crypto.randomUUID() : `store-${Date.now()}`,
      code: trimmedCode,
      name: name.trim(),
      city: city?.trim() ?? null,
      created_at: new Date().toISOString(),
    };
    this.db.stores.push(newStore);

    // Also populate default products for new store
    const sampleProducts = this.db.products.filter((p) => p.store_id === this.db.stores[0]?.id);
    const nowIso = new Date().toISOString();
    sampleProducts.forEach((p) => {
      this.db.products.push({
        ...p,
        id: `p-${newStore.code.toLowerCase()}-${p.id.slice(3)}`,
        store_id: newStore.id,
        stock: Math.floor(Math.random() * 80) + 10,
        created_at: nowIso,
        updated_at: nowIso,
      });
    });

    this.saveToStorage();
    this.emit("stores");
    return newStore.id;
  }

  // ---------------------------------------------------------------------------
  // Products
  // ---------------------------------------------------------------------------

  public getProducts(scope: string | "all" | null): Product[] {
    if (!scope || scope === "all") {
      return [...this.db.products];
    }
    return this.db.products.filter((p) => p.store_id === scope);
  }

  public saveProduct(input: {
    id?: string;
    store_id?: string;
    name: string;
    category: string;
    price: number;
    reorder_threshold: number;
    expiry_date: string | null;
    initial_stock?: number;
  }): string {
    const nowIso = new Date().toISOString();
    if (input.id) {
      const idx = this.db.products.findIndex((p) => p.id === input.id);
      if (idx === -1) throw new Error("Product not found");
      this.db.products[idx] = {
        ...this.db.products[idx],
        name: input.name.trim(),
        category: input.category.trim(),
        price: input.price,
        reorder_threshold: input.reorder_threshold,
        expiry_date: input.expiry_date,
        updated_at: nowIso,
      };
      this.saveToStorage();
      this.emit("products", this.db.products[idx].store_id);
      return input.id;
    } else {
      const storeId = input.store_id || this.db.stores[0]?.id;
      if (!storeId) throw new Error("store_id is required");
      const newProduct: Product = {
        id: `p-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        store_id: storeId,
        name: input.name.trim(),
        category: input.category.trim(),
        price: input.price,
        reorder_threshold: input.reorder_threshold,
        stock: input.initial_stock ?? 0,
        expiry_date: input.expiry_date,
        demand_level: "medium",
        created_at: nowIso,
        updated_at: nowIso,
      };
      this.db.products.push(newProduct);
      this.saveToStorage();
      this.emit("products", storeId);
      return newProduct.id;
    }
  }

  public adjustProductStock(
    productId: string,
    delta: number,
    orderType: string = "adjustment",
    notes?: string,
  ): number {
    const p = this.db.products.find((item) => item.id === productId);
    if (!p) throw new Error("Product not found");

    const newStock = Math.max(0, p.stock + delta);
    p.stock = newStock;
    p.updated_at = new Date().toISOString();

    // Record order movement
    this.db.orders.unshift({
      id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      store_id: p.store_id,
      product_id: p.id,
      quantity: Math.abs(delta),
      order_type: orderType,
      status: "completed",
      notes: notes ?? `${orderType}: ${delta > 0 ? "+" : ""}${delta}`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      products: { id: p.id, name: p.name },
    });

    this.checkAndSyncProductAlerts(p);
    this.saveToStorage();
    this.emit("products", p.store_id);
    this.emit("orders", p.store_id);
    return newStock;
  }

  public recordSale(productId: string, quantity: number, channelId?: string): number {
    const p = this.db.products.find((item) => item.id === productId);
    if (!p) throw new Error("Product not found");

    const qty = Math.max(1, quantity);
    const newStock = Math.max(0, p.stock - qty);
    p.stock = newStock;
    p.updated_at = new Date().toISOString();

    // Record in daily sales
    const today = storeDayKey(new Date());
    let saleRow = this.db.dailySales.find(
      (s) => s.product_id === p.id && s.store_id === p.store_id && s.day === today,
    );
    if (saleRow) {
      saleRow.units += qty;
      saleRow.revenue += Math.round(qty * p.price * 100) / 100;
    } else {
      this.db.dailySales.push({
        product_id: p.id,
        store_id: p.store_id,
        day: today,
        units: qty,
        revenue: Math.round(qty * p.price * 100) / 100,
      });
    }

    this.checkAndSyncProductAlerts(p);
    this.saveToStorage();
    this.emit("products", p.store_id);
    this.emit("sales", p.store_id);
    return newStock;
  }

  private checkAndSyncProductAlerts(p: Product) {
    if (p.stock <= p.reorder_threshold) {
      const existing = this.db.alerts.find(
        (a) => a.product_id === p.id && a.type === "low_stock" && !a.is_resolved,
      );
      if (!existing) {
        this.db.alerts.unshift({
          id: `alt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          store_id: p.store_id,
          product_id: p.id,
          type: "low_stock",
          title: p.stock <= 5 ? "Critical Low Stock" : "Reorder Threshold Hit",
          message: `${p.name} has reached ${p.stock} units (threshold: ${p.reorder_threshold}).`,
          action_type: "reorder",
          is_resolved: false,
          created_at: new Date().toISOString(),
          products: { id: p.id, name: p.name, stock: p.stock },
        });
        this.emit("alerts", p.store_id);
      }
    } else {
      // Auto-resolve low stock alert if restocked above threshold
      this.db.alerts.forEach((a) => {
        if (a.product_id === p.id && a.type === "low_stock" && !a.is_resolved) {
          a.is_resolved = true;
          this.emit("alerts", p.store_id);
        }
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Alerts
  // ---------------------------------------------------------------------------

  public getAlerts(scope: string | "all" | null): Alert[] {
    let list = this.db.alerts;
    if (scope === "all") {
      list = list.filter((a) => !a.is_resolved);
    } else if (scope) {
      list = list.filter((a) => a.store_id === scope);
    }
    // Attach fresh product reference
    return list.map((a) => {
      const prod = this.db.products.find((p) => p.id === a.product_id);
      return {
        ...a,
        products: prod ? { id: prod.id, name: prod.name, stock: prod.stock } : a.products,
      };
    });
  }

  public resolveAlert(alertId: string) {
    const alert = this.db.alerts.find((a) => a.id === alertId);
    if (!alert) throw new Error("Alert not found");
    alert.is_resolved = true;
    this.saveToStorage();
    this.emit("alerts", alert.store_id);
  }

  // ---------------------------------------------------------------------------
  // Orders & Stock Movement
  // ---------------------------------------------------------------------------

  public getOrders(storeId: string | null): Order[] {
    if (!storeId) return [];
    return this.db.orders
      .filter((o) => o.store_id === storeId)
      .map((o) => {
        const prod = this.db.products.find((p) => p.id === o.product_id);
        return {
          ...o,
          products: prod ? { id: prod.id, name: prod.name } : o.products,
        };
      });
  }

  public createPurchaseOrders(items: { product_id: string; quantity: number }[]): number {
    let count = 0;
    const nowIso = new Date().toISOString();
    items.forEach((item) => {
      const p = this.db.products.find((prod) => prod.id === item.product_id);
      if (!p) return;
      this.db.orders.unshift({
        id: `ord-${Date.now()}-${count}`,
        store_id: p.store_id,
        product_id: p.id,
        quantity: item.quantity,
        order_type: "generated",
        status: "pending",
        notes: `PO generated for ${p.name} (${item.quantity} units)`,
        created_at: nowIso,
        updated_at: nowIso,
        products: { id: p.id, name: p.name },
      });
      count++;
    });
    this.saveToStorage();
    this.emit("orders");
    return count;
  }

  public receiveOrder(orderId: string): number {
    const order = this.db.orders.find((o) => o.id === orderId);
    if (!order) throw new Error("Order not found");
    if (order.status === "completed") throw new Error("Order already received");

    order.status = "completed";
    order.updated_at = new Date().toISOString();

    const p = this.db.products.find((prod) => prod.id === order.product_id);
    let newStock = 0;
    if (p) {
      newStock = p.stock + order.quantity;
      p.stock = newStock;
      p.updated_at = new Date().toISOString();
      this.checkAndSyncProductAlerts(p);
      this.emit("products", p.store_id);
    }
    this.saveToStorage();
    this.emit("orders", order.store_id);
    return newStock;
  }

  public cancelOrder(orderId: string) {
    const order = this.db.orders.find((o) => o.id === orderId);
    if (!order) throw new Error("Order not found");
    order.status = "cancelled";
    order.updated_at = new Date().toISOString();
    this.saveToStorage();
    this.emit("orders", order.store_id);
  }

  public transferStock(
    fromProductId: string,
    toStoreId: string,
    quantity: number,
    notes?: string,
  ): { from_stock: number; to_stock: number; to_product_id: string } {
    const src = this.db.products.find((p) => p.id === fromProductId);
    if (!src) throw new Error("Source product not found");
    if (src.stock < quantity) throw new Error(`Insufficient stock (available: ${src.stock})`);

    const destStore = this.db.stores.find((s) => s.id === toStoreId);
    if (!destStore) throw new Error("Destination store not found");

    let destProd = this.db.products.find(
      (p) => p.store_id === toStoreId && p.name.toLowerCase() === src.name.toLowerCase(),
    );
    const nowIso = new Date().toISOString();

    if (!destProd) {
      destProd = {
        id: `p-${destStore.code.toLowerCase()}-${Date.now()}`,
        store_id: toStoreId,
        name: src.name,
        category: src.category,
        price: src.price,
        stock: 0,
        reorder_threshold: src.reorder_threshold,
        demand_level: src.demand_level,
        expiry_date: src.expiry_date,
        created_at: nowIso,
        updated_at: nowIso,
      };
      this.db.products.push(destProd);
    }

    src.stock -= quantity;
    src.updated_at = nowIso;
    destProd.stock += quantity;
    destProd.updated_at = nowIso;

    // Movement logs
    this.db.orders.unshift({
      id: `ord-tr-out-${Date.now()}`,
      store_id: src.store_id,
      product_id: src.id,
      quantity,
      order_type: "transfer_out",
      status: "completed",
      notes: notes || `Transfer to ${destStore.code}`,
      created_at: nowIso,
      updated_at: nowIso,
      products: { id: src.id, name: src.name },
    });
    this.db.orders.unshift({
      id: `ord-tr-in-${Date.now()}`,
      store_id: destStore.id,
      product_id: destProd.id,
      quantity,
      order_type: "transfer_in",
      status: "completed",
      notes: notes || `Transfer from ${src.name}`,
      created_at: nowIso,
      updated_at: nowIso,
      products: { id: destProd.id, name: destProd.name },
    });

    this.checkAndSyncProductAlerts(src);
    this.checkAndSyncProductAlerts(destProd);
    this.saveToStorage();

    this.emit("products", src.store_id);
    this.emit("products", destStore.id);
    this.emit("orders");

    return {
      from_stock: src.stock,
      to_stock: destProd.stock,
      to_product_id: destProd.id,
    };
  }

  // ---------------------------------------------------------------------------
  // Daily Sales History (for classical forecasting decomposition)
  // ---------------------------------------------------------------------------

  public getDailySales(scope: string | "all" | null): DailySalesRow[] {
    if (!scope || scope === "all") {
      return [...this.db.dailySales];
    }
    return this.db.dailySales.filter((s) => s.store_id === scope);
  }

  // ---------------------------------------------------------------------------
  // Channels
  // ---------------------------------------------------------------------------

  public getChannels(): Channel[] {
    return [...this.db.channels];
  }

  public getStoreChannels(storeId: string | null): StoreChannel[] {
    if (!storeId) return [];
    return this.db.storeChannels.filter((sc) => sc.store_id === storeId);
  }

  public toggleStoreChannel(storeId: string, channelId: string, isEnabled: boolean) {
    let sc = this.db.storeChannels.find(
      (item) => item.store_id === storeId && item.channel_id === channelId,
    );
    if (sc) {
      sc.is_enabled = isEnabled;
      sc.updated_at = new Date().toISOString();
    } else {
      sc = {
        id: `sc-${storeId}-${channelId}`,
        store_id: storeId,
        channel_id: channelId,
        is_enabled: isEnabled,
        updated_at: new Date().toISOString(),
      };
      this.db.storeChannels.push(sc);
    }
    this.saveToStorage();
    this.emit("channels", storeId);
  }

  public getListings(storeId: string | null): ChannelListing[] {
    if (!storeId) return [];
    return this.db.channelListings.filter((l) => l.store_id === storeId);
  }

  public getChannelOrders(storeId: string | null, limit = 60): ChannelOrder[] {
    if (!storeId) return [];
    return this.db.channelOrders.filter((o) => o.store_id === storeId).slice(0, limit);
  }

  public getChannelEvents(storeId: string | null): ChannelEvent[] {
    if (!storeId) return [];
    return this.db.channelEvents.filter((e) => e.store_id === storeId);
  }

  public getDailyChannelSales(storeId: string | null): DailyChannelSalesRow[] {
    if (!storeId) return [];
    return this.db.dailyChannelSales.filter((s) => s.store_id === storeId);
  }

  // ---------------------------------------------------------------------------
  // Suppliers
  // ---------------------------------------------------------------------------

  public getSuppliers(): Supplier[] {
    return [...this.db.suppliers];
  }

  public upsertSupplier(supplier: Partial<Supplier>): Supplier {
    const existingIdx = supplier.id ? this.db.suppliers.findIndex((s) => s.id === supplier.id) : -1;
    if (existingIdx >= 0) {
      this.db.suppliers[existingIdx] = {
        ...this.db.suppliers[existingIdx],
        ...supplier,
      } as Supplier;
      this.saveToStorage();
      this.emit("suppliers");
      return this.db.suppliers[existingIdx];
    } else {
      const newSupplier: Supplier = {
        id: supplier.id || `sup-${Date.now()}`,
        code: supplier.code || `SUP-NEW-${this.db.suppliers.length + 1}`,
        name: supplier.name || "New Supplier",
        category: supplier.category || "General",
        contact_person: supplier.contact_person || null,
        email: supplier.email || null,
        phone: supplier.phone || null,
        lead_time_days: supplier.lead_time_days ?? 2,
        min_order_qty: supplier.min_order_qty ?? 10,
        min_order_value: supplier.min_order_value ?? 1000,
        payment_terms: supplier.payment_terms || "Net 15",
        is_active: supplier.is_active ?? true,
      };
      this.db.suppliers.push(newSupplier);
      this.saveToStorage();
      this.emit("suppliers");
      return newSupplier;
    }
  }

  // ---------------------------------------------------------------------------
  // Nightly Maintenance Sweep
  // ---------------------------------------------------------------------------

  public runNightlyMaintenance(): {
    ok: boolean;
    products_evaluated: number;
    active_alerts: number;
    cleaned_old_alerts: number;
    duration_ms: number;
    timestamp: string;
  } {
    const start = performance.now();
    let evaluated = 0;
    const now = new Date();

    this.db.products.forEach((p) => {
      evaluated++;
      this.checkAndSyncProductAlerts(p);

      // Expiry sweep (< 7 days)
      if (p.expiry_date) {
        const exp = new Date(p.expiry_date).getTime();
        const diffDays = (exp - now.getTime()) / (1000 * 3600 * 24);
        if (diffDays <= 7 && diffDays > 0) {
          const hasExpAlert = this.db.alerts.some(
            (a) => a.product_id === p.id && a.type === "expiring_soon" && !a.is_resolved,
          );
          if (!hasExpAlert) {
            this.db.alerts.unshift({
              id: `alt-exp-${Date.now()}-${p.id}`,
              store_id: p.store_id,
              product_id: p.id,
              type: "expiring_soon",
              title: "Near Expiry Alert",
              message: `${p.name} batch expires in ${Math.ceil(diffDays)} days. Action required.`,
              action_type: "discount",
              is_resolved: false,
              created_at: new Date().toISOString(),
              products: { id: p.id, name: p.name, stock: p.stock },
            });
          }
        }
      }
    });

    const duration = Math.round(performance.now() - start);
    const activeAlerts = this.db.alerts.filter((a) => !a.is_resolved).length;

    const log: MaintenanceLog = {
      id: `log-${Date.now()}`,
      job_name: "nightly_expiry_and_alerts_sweep",
      status: "success",
      products_evaluated: evaluated,
      active_alerts: activeAlerts,
      cleaned_old_alerts: 0,
      duration_ms: Math.max(12, duration),
      error_message: null,
      executed_at: new Date().toISOString(),
    };
    this.db.maintenanceLogs.unshift(log);

    this.saveToStorage();
    this.emit("alerts");

    return {
      ok: true,
      products_evaluated: evaluated,
      active_alerts: activeAlerts,
      cleaned_old_alerts: 0,
      duration_ms: log.duration_ms,
      timestamp: log.executed_at,
    };
  }

  // ---------------------------------------------------------------------------
  // Real-Time Quick Commerce Order Simulator
  // ---------------------------------------------------------------------------

  public simulateLiveOrder(targetStoreId?: string) {
    const store = targetStoreId
      ? this.db.stores.find((s) => s.id === targetStoreId) ?? this.db.stores[0]
      : this.db.stores[Math.floor(Math.random() * this.db.stores.length)];

    if (!store) return;

    const storeProducts = this.db.products.filter((p) => p.store_id === store.id && p.stock > 0);
    if (storeProducts.length === 0) return;

    // Pick 1 or 2 items
    const p1 = storeProducts[Math.floor(Math.random() * storeProducts.length)];
    const qty1 = Math.min(p1.stock, Math.floor(Math.random() * 2) + 1);

    const channel = this.db.channels[Math.floor(Math.random() * 3)]; // Swiggy, Blinkit, or Zepto
    const customerNames = [
      "Aarav Patel",
      "Neha Singhania",
      "Karthik Raja",
      "Pooja Nair",
      "Rohan Deshmukh",
      "Simran Kaur",
    ];
    const customer = customerNames[Math.floor(Math.random() * customerNames.length)];
    const addresses = [
      "Flat 301, Brigade Gateway",
      "House 42, 12th Main, 4th Block",
      "Tower 3, Prestige Palms",
      "7th Cross, Indiranagar Stage 1",
    ];
    const address = addresses[Math.floor(Math.random() * addresses.length)];

    const orderId = `ORD-${channel.code.slice(0, 2).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const totalAmount = qty1 * p1.price;

    // Decrement stock
    this.recordSale(p1.id, qty1, channel.id);

    // Add channel order
    this.db.channelOrders.unshift({
      id: `co-${Date.now()}`,
      store_id: store.id,
      channel_id: channel.id,
      channel_order_id: orderId,
      customer_name: customer,
      delivery_address: address,
      status: "picking",
      item_count: qty1,
      total_amount: totalAmount,
      placed_at: new Date().toISOString(),
      channel_order_items: [
        {
          id: `coi-${Date.now()}-1`,
          channel_order_id: `co-${Date.now()}`,
          product_id: p1.id,
          quantity: qty1,
          unit_price: p1.price,
          total_price: totalAmount,
        },
      ],
    });

    // Add channel event
    this.db.channelEvents.unshift({
      id: `evt-${Date.now()}`,
      store_id: store.id,
      channel_id: channel.id,
      event_type: "order.received",
      message: `Incoming ${channel.name} order #${orderId} (₹${totalAmount}) for ${p1.name} (${qty1}x)`,
      payload: { order_id: orderId, items: qty1 },
      created_at: new Date().toISOString(),
    });

    // Cap orders and events list
    if (this.db.channelOrders.length > 80) this.db.channelOrders.pop();
    if (this.db.channelEvents.length > 60) this.db.channelEvents.pop();

    this.saveToStorage();
    this.emit("orders", store.id);
  }

  public startSimulation(intervalMs = 25_000) {
    if (this.simulationTimer) clearInterval(this.simulationTimer);
    this.simulationActive = true;
    this.simulationTimer = setInterval(() => {
      if (this.simulationActive) {
        this.simulateLiveOrder();
      }
    }, intervalMs);
  }

  public stopSimulation() {
    this.simulationActive = false;
    if (this.simulationTimer) {
      clearInterval(this.simulationTimer);
      this.simulationTimer = null;
    }
  }

  public isSimulationActive(): boolean {
    return this.simulationActive;
  }
}

export const localDataEngine = new LocalDataEngine();
