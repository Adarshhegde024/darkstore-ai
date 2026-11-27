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

/** Build a compact, current snapshot of the store for the model. */
async function buildStoreContext(): Promise<string> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return "LIVE STORE DATA: unavailable (database credentials not configured).";

  const db = createClient(url, key, { auth: { persistSession: false } });
  const now = new Date();
  const today = dayKey(now);
  const since = dayKey(new Date(now.getTime() - 14 * 86_400_000));

  const [products, sales, alerts, orders] = await Promise.all([
    db.from("products").select("id, name, category, stock, reorder_threshold, price, expiry_date, demand_level").order("name").limit(300),
    db.from("daily_product_sales").select("product_id, day, units").gte("day", since).lt("day", today).limit(5000),
    db.from("alerts").select("type, title, message").eq("is_resolved", false).order("created_at", { ascending: false }).limit(30),
    db.from("orders").select("quantity, status, product_id").in("status", ["pending", "processing"]).limit(100),
  ]);

  if (products.error) {
    console.error("context: products", products.error);
    return "LIVE STORE DATA: unavailable (database query failed).";
  }

  // 14-day and 7-day unit sales per product, plus a day-of-week profile.
  const last7Start = dayKey(new Date(now.getTime() - 7 * 86_400_000));
  const units14 = new Map<string, number>();
  const units7 = new Map<string, number>();
  const byWeekday = new Array(7).fill(0);
  for (const r of sales.data ?? []) {
    if (r.day < since || r.day >= today) continue;
    const u = Number(r.units) || 0;
    units14.set(r.product_id, (units14.get(r.product_id) ?? 0) + u);
    if (r.day >= last7Start) units7.set(r.product_id, (units7.get(r.product_id) ?? 0) + u);
    byWeekday[new Date(`${r.day}T00:00:00Z`).getUTCDay()] += u;
  }
  const onOrder = new Map<string, number>();
  for (const o of orders.data ?? []) {
    if (o.product_id) onOrder.set(o.product_id, (onOrder.get(o.product_id) ?? 0) + o.quantity);
  }

  const lines = (products.data ?? []).map((p) => {
    const avg = (units14.get(p.id) ?? 0) / 14;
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

  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const profile = byWeekday.map((u, i) => `${weekdays[i]} ${Math.round(u / 2)}`).join(", ");

  return [
    `LIVE STORE DATA (as of ${now.toLocaleString("en-IN", { timeZone: STORE_TZ })} IST)`,
    `Products (${lines.length}): name | category | stock | reorder threshold | price | units sold last 7 days | avg units/day (14d) | days of cover | demand level | open purchase orders | expiry`,
    ...lines.map((l) => `- ${l}`),
    "",
    `Store-wide average units by weekday (last 2 weeks): ${profile}`,
    "",
    `Open alerts (${alerts.data?.length ?? 0}):`,
    ...(alerts.data ?? []).map((a) => `- [${a.type}] ${a.title}: ${a.message}`),
  ].join("\n");
}

const SYSTEM_PROMPT = `You are DarkStore AI's store operations assistant for a quick-commerce dark store in India.
You help the store manager with inventory, demand, replenishment, expiry and stock optimisation.

Rules:
- Base every number on the LIVE STORE DATA below. Never invent products, stock levels or sales.
- If the data doesn't contain what's needed, say so briefly and suggest what to record.
- "Running low" means stock below the reorder threshold or under ~3 days of cover.
- When recommending an order quantity, aim to cover a 2-day supplier lead time plus ~7 days of average demand, and state the maths briefly.
- Prices are in Indian Rupees (₹).
- Be concise and actionable: short bullet lists, bold the product names, no more than ~150 words unless asked.
- For general-knowledge questions, answer briefly and steer back to store operations.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    let body: { messages?: unknown };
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
      context = await buildStoreContext();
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
