import { createClient } from "npm:@supabase/supabase-js@2.75.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL = Deno.env.get("AI_MODEL") ?? "google/gemini-2.5-flash";
const AI_GATEWAY_URL = Deno.env.get("AI_GATEWAY_URL") ?? "https://ai.gateway.lovable.dev/v1/chat/completions";
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 24000;
const STORE_TZ = "Asia/Kolkata";

type ChatMessage = { role: "user" | "assistant"; content: string };

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Validate and trim the client-supplied history. Returns null if unusable. */
function sanitizeMessages(input: unknown): ChatMessage[] | null {
  if (!Array.isArray(input)) return null;
  const msgs = input
    .filter(
      (m): m is ChatMessage =>
        m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }))
    .filter((m) => m.content.trim().length > 0)
    .slice(-MAX_MESSAGES);

  // Drop oldest messages until under the total budget.
  let total = msgs.reduce((a, m) => a + m.content.length, 0);
  while (msgs.length > 1 && total > MAX_TOTAL_CHARS) total -= msgs.shift()!.content.length;

  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return null;
  return msgs;
}

function dayKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAD_TIME_DAYS = 2;
const TARGET_COVER_DAYS = 7;

type Row = { id: string; store_id: string; name: string; stock: number; reorder_threshold: number };

/**
 * Build a compact, current snapshot for the model: the selected store in
 * detail, plus what other stores could spare for anything running low here.
 */
async function buildStoreContext(storeId: string | null): Promise<string> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return "LIVE STORE DATA: unavailable (database credentials not configured).";

  const db = createClient(url, key, { auth: { persistSession: false } });
  const now = new Date();
  const today = dayKey(now);
  const since = dayKey(new Date(now.getTime() - 14 * 86_400_000));

  const storesRes = await db.from("stores").select("id, code, name, city").order("code");
  if (storesRes.error) {
    console.error("context: stores", storesRes.error);
    return "LIVE STORE DATA: unavailable (database query failed).";
  }
  const stores = storesRes.data ?? [];
  const store = stores.find((s) => s.id === storeId) ?? stores[0];
  if (!store) return "LIVE STORE DATA: no stores have been set up yet.";
  const code = new Map(stores.map((s) => [s.id, s.code]));

  const midnight = new Date(`${today}T00:00:00+05:30`).toISOString();
  const [products, network, sales, alerts, orders, channels, channelSales, channelOrders] = await Promise.all([
    db.from("products").select("id, name, category, stock, reorder_threshold, price, expiry_date, demand_level")
      .eq("store_id", store.id).order("name").limit(300),
    db.from("products").select("id, store_id, name, stock, reorder_threshold").limit(3000),
    db.from("daily_product_sales").select("product_id, store_id, day, units").gte("day", since).lt("day", today).limit(20000),
    db.from("alerts").select("type, title, message").eq("store_id", store.id).eq("is_resolved", false)
      .order("created_at", { ascending: false }).limit(30),
    db.from("orders").select("quantity, status, product_id").eq("store_id", store.id)
      .in("status", ["pending", "processing"]).limit(100),
    db.from("channels").select("id, name, commission_pct"),
    db.from("daily_channel_sales").select("channel_id, day, units, revenue").eq("store_id", store.id).gte("day", since).lt("day", today).limit(5000),
    db.from("channel_orders").select("channel_id, status, reject_reason").eq("store_id", store.id).gte("placed_at", midnight).limit(2000),
  ]);

  if (products.error) {
    console.error("context: products", products.error);
    return "LIVE STORE DATA: unavailable (database query failed).";
  }

  // 14-day and 7-day unit sales per product (all stores), and this store's weekday profile.
  const last7Start = dayKey(new Date(now.getTime() - 7 * 86_400_000));
  const units14 = new Map<string, number>();
  const units7 = new Map<string, number>();
  const byWeekday = new Array(7).fill(0);
  for (const r of sales.data ?? []) {
    if (r.day < since || r.day >= today) continue;
    const u = Number(r.units) || 0;
    units14.set(r.product_id, (units14.get(r.product_id) ?? 0) + u);
    if (r.day >= last7Start) units7.set(r.product_id, (units7.get(r.product_id) ?? 0) + u);
    if (r.store_id === store.id) byWeekday[new Date(`${r.day}T00:00:00Z`).getUTCDay()] += u;
  }
  const avgDaily = (id: string) => (units14.get(id) ?? 0) / 14;
  const onOrder = new Map<string, number>();
  for (const o of orders.data ?? []) {
    if (o.product_id) onOrder.set(o.product_id, (onOrder.get(o.product_id) ?? 0) + o.quantity);
  }

  const lines = (products.data ?? []).map((p) => {
    const avg = avgDaily(p.id);
    const cover = avg > 0 ? (p.stock / avg).toFixed(1) : "n/a";
    const expiry = p.expiry_date ? Math.ceil((new Date(p.expiry_date).getTime() - now.getTime()) / 86_400_000) : null;
    return [
      p.name,
      p.category,
      `stock ${p.stock}`,
      `threshold ${p.reorder_threshold}`,
      `₹${p.price}`,
      `sold7d ${units7.get(p.id) ?? 0}`,
      `avg/day ${avg.toFixed(1)}`,
      `cover ${cover}d`,
      `demand ${p.demand_level ?? "?"}`,
      onOrder.has(p.id) ? `on-order ${onOrder.get(p.id)}` : null,
      expiry !== null ? (expiry < 0 ? "EXPIRED" : `expires in ${expiry}d`) : null,
    ].filter(Boolean).join(" | ");
  });

  // Cross-store availability for SKUs running low here.
  const byName = new Map<string, Row[]>();
  for (const r of (network.data ?? []) as Row[]) {
    const k = r.name.trim().toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), r]);
  }
  const crossStore: string[] = [];
  for (const p of products.data ?? []) {
    const avg = avgDaily(p.id);
    const low = p.stock < p.reorder_threshold || (avg > 0 && p.stock / avg <= LEAD_TIME_DAYS + 1);
    if (!low) continue;
    const others = (byName.get(p.name.trim().toLowerCase()) ?? []).filter((r) => r.store_id !== store.id);
    if (!others.length) continue;
    const parts = others.map((r) => {
      const a = avgDaily(r.id);
      const keep = Math.max(r.reorder_threshold, Math.ceil(a * (LEAD_TIME_DAYS + TARGET_COVER_DAYS)));
      const spare = Math.max(0, r.stock - keep);
      return `${code.get(r.store_id)}: stock ${r.stock}, cover ${a > 0 ? (r.stock / a).toFixed(1) : "n/a"}d, can spare ${spare}`;
    });
    crossStore.push(`- ${p.name} → ${parts.join("; ")}`);
  }

  // Sales channel mix (last 7 full days) and today's channel orders.
  const chName = new Map((channels.data ?? []).map((c) => [c.id, c]));
  const mix = new Map<string, { units: number; revenue: number }>();
  for (const r of channelSales.data ?? []) {
    if (!r.channel_id || r.day < last7Start) continue;
    const m = mix.get(r.channel_id) ?? { units: 0, revenue: 0 };
    m.units += Number(r.units) || 0;
    m.revenue += Number(r.revenue) || 0;
    mix.set(r.channel_id, m);
  }
  const mixLines = [...mix.entries()]
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .map(([id, m]) => {
      const c = chName.get(id);
      const commission = (m.revenue * Number(c?.commission_pct ?? 0)) / 100;
      return `- ${c?.name ?? "Unknown"}: ${m.units} units, ₹${Math.round(m.revenue)} gross, ₹${Math.round(m.revenue - commission)} net after ${Number(c?.commission_pct ?? 0)}% commission`;
    });
  const todayByChannel = new Map<string, { total: number; rejected: number; open: number }>();
  const rejectReasons = new Map<string, number>();
  for (const o of channelOrders.data ?? []) {
    const t = todayByChannel.get(o.channel_id) ?? { total: 0, rejected: 0, open: 0 };
    t.total++;
    if (o.status === "rejected") {
      t.rejected++;
      if (o.reject_reason) rejectReasons.set(o.reject_reason, (rejectReasons.get(o.reject_reason) ?? 0) + 1);
    }
    if (["accepted", "packed", "dispatched"].includes(o.status)) t.open++;
    todayByChannel.set(o.channel_id, t);
  }
  const todayLines = [...todayByChannel.entries()].map(
    ([id, t]) => `- ${chName.get(id)?.name ?? "Unknown"}: ${t.total} orders, ${t.open} open, ${t.rejected} rejected`,
  );

  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const profile = byWeekday.map((u, i) => `${weekdays[i]} ${Math.round(u / 2)}`).join(", ");

  return [
    `LIVE STORE DATA (as of ${now.toLocaleString("en-IN", { timeZone: STORE_TZ })} IST)`,
    `Current store: ${store.code} ${store.name}${store.city ? `, ${store.city}` : ""}`,
    `Stores in network: ${stores.map((s) => `${s.code} ${s.name}`).join("; ")}`,
    "",
    `Products in ${store.code} (${lines.length}): name | category | stock | reorder threshold | price | units sold last 7 days | avg units/day (14d) | days of cover | demand level | open purchase orders | expiry`,
    ...lines.map((l) => `- ${l}`),
    "",
    `${store.code} average units by weekday (last 2 weeks): ${profile}`,
    "",
    `Open alerts in ${store.code} (${alerts.data?.length ?? 0}):`,
    ...(alerts.data ?? []).map((a) => `- [${a.type}] ${a.title}: ${a.message}`),
    "",
    `Sales by channel in ${store.code} (last 7 days):`,
    ...(mixLines.length ? mixLines : ["- no channel sales recorded"]),
    "",
    `Channel orders today in ${store.code}:`,
    ...(todayLines.length ? todayLines : ["- none yet"]),
    ...(rejectReasons.size
      ? [`Top rejection reasons today: ${[...rejectReasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([r, n]) => `${r} (${n})`).join("; ")}`]
      : []),
    "",
    crossStore.length
      ? `Other stores' stock for SKUs running low in ${store.code} ("can spare" = above their threshold + 9 days of their own demand):`
      : `No other store stocks the SKUs running low in ${store.code}, or nothing is running low.`,
    ...crossStore,
  ].join("\n");
}

const SYSTEM_PROMPT = `You are DarkStore AI's store operations assistant for a network of quick-commerce dark stores in India.
You help the manager of the current store with inventory, demand, replenishment, expiry and stock optimisation.
The store sells one shared stock pool on many delivery apps (Swiggy Instamart, Blinkit, Zepto, Flipkart Minutes, Amazon Now, BigBasket and its own app), so you can also advise on channel mix, commissions, rejected orders and per-channel safety buffers.

Rules:
- Base every number on the LIVE STORE DATA below. Never invent products, stock levels or sales.
- If the data doesn't contain what's needed, say so briefly and suggest what to record.
- "Running low" means stock below the reorder threshold or under ~3 days of cover.
- When recommending an order quantity, aim to cover a 2-day supplier lead time plus ~7 days of average demand, and state the maths briefly.
- Prices are in Indian Rupees (₹).
- Answer for the current store unless asked about another. When a SKU is short and another store can spare it, suggest an inter-store transfer (faster than a purchase order) using only the "can spare" quantity, and name the source store code.
- Be concise and actionable: short bullet lists, bold the product names, no more than ~150 words unless asked.
- For general-knowledge questions, answer briefly and steer back to store operations.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    let body: { messages?: unknown; store_id?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const messages = sanitizeMessages(body?.messages);
    if (!messages) return json({ error: "Send a non-empty messages array ending with a user message." }, 400);

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    let context: string;
    try {
      const storeId = typeof body?.store_id === "string" && UUID_RE.test(body.store_id) ? body.store_id : null;
      context = await buildStoreContext(storeId);
    } catch (e) {
      console.error("context error:", e);
      context = "LIVE STORE DATA: unavailable (error loading data).";
    }

    const response = await fetch(AI_GATEWAY_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: "system", content: `${SYSTEM_PROMPT}\n\n${context}` }, ...messages],
        stream: true,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("AI gateway error:", response.status, text);
      if (response.status === 429) return json({ error: "Rate limits exceeded, please try again later." }, 429);
      if (response.status === 402) return json({ error: "Payment required, please add credits to your workspace." }, 402);
      return json({ error: "AI gateway error" }, 502);
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
    });
  } catch (e) {
    console.error("chat error:", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});
