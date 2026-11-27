import nodeAssert from "node:assert/strict";

const assert = (v: unknown, msg?: string) => nodeAssert.ok(v, msg);
const assertEquals = (a: unknown, b: unknown) => nodeAssert.deepStrictEqual(a, b);
const assertThrows = (fn: () => unknown, cls: new (...a: never[]) => Error) => nodeAssert.throws(fn, cls);
const assertRejects = (fn: () => Promise<unknown>) => nodeAssert.rejects(fn);
import {
  PayloadError,
  advanceOrders,
  generateOrders,
  genericAdapter,
  hmacHex,
  mulberry32,
  verifySignature,
  type SimContext,
} from "./lib.ts";
import { createHandler, type Repo } from "./handler.ts";

// ------------------------------------------------------------------ lib

Deno.test("hmac matches a known SHA-256 vector", async () => {
  // RFC 4231 test case 2
  assertEquals(
    await hmacHex("Jefe", "what do ya want for nothing?"),
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
  );
});

Deno.test("verifySignature accepts valid, rejects tampered / stale / missing", async () => {
  const now = 1_800_000_000;
  const body = '{"event":"order.created"}';
  const sig = `sha256=${await hmacHex("s3cret", `${now}.${body}`)}`;
  assertEquals(await verifySignature("s3cret", body, String(now), sig, now), { ok: true });
  assertEquals((await verifySignature("s3cret", body + " ", String(now), sig, now)).ok, false);
  assertEquals((await verifySignature("wrong", body, String(now), sig, now)).ok, false);
  assertEquals((await verifySignature("s3cret", body, String(now - 600), sig, now)).ok, false);
  assertEquals((await verifySignature("s3cret", body, null, sig, now)).ok, false);
});

Deno.test("generic adapter parses orders and cancellations, rejects bad payloads", () => {
  const e = genericAdapter.parse({
    event: "order.created", order_id: "Z-1", store_code: "DS-01",
    items: [{ sku: "ZEP-1", quantity: 2, unit_price: 20 }], customer_area: "HSR",
  });
  assertEquals(e, {
    type: "order.created", externalOrderId: "Z-1", storeCode: "DS-01",
    items: [{ sku: "ZEP-1", quantity: 2, unitPrice: 20 }], customerArea: "HSR", placedAt: undefined,
  });
  assertEquals(genericAdapter.parse({ event: "order.cancelled", order_id: "Z-1" }), { type: "order.cancelled", externalOrderId: "Z-1" });
  assertThrows(() => genericAdapter.parse({ event: "order.created", order_id: "Z", store_code: "DS-01", items: [] }), PayloadError);
  assertThrows(() => genericAdapter.parse({ event: "order.created", order_id: "Z", store_code: "DS-01", items: [{ sku: "A", quantity: 0 }] }), PayloadError);
  assertThrows(() => genericAdapter.parse({ event: "refund", order_id: "Z" }), PayloadError);
  assertThrows(() => genericAdapter.parse(null), PayloadError);
});

const ctx: SimContext = {
  storeCode: "DS-01",
  channels: [{ code: "zepto" }, { code: "blinkit" }, { code: "direct" }],
  listings: [
    { channelCode: "zepto", sku: "ZEP-A", price: 20, publishedQty: 50, demandLevel: "high" },
    { channelCode: "zepto", sku: "ZEP-B", price: 40, publishedQty: 0, demandLevel: "high" },
    { channelCode: "blinkit", sku: "BLI-A", price: 21, publishedQty: 30, demandLevel: "low" },
    { channelCode: "direct", sku: "DIR-A", price: 20, publishedQty: 99, demandLevel: "high" },
  ],
};

Deno.test("simulator only orders what channels show, never on the direct channel", () => {
  const orders = generateOrders(ctx, 200, mulberry32(7));
  assert(orders.length > 150);
  for (const { channelCode, event } of orders) {
    assert(channelCode === "zepto" || channelCode === "blinkit");
    for (const i of event.items) {
      assert(i.sku !== "ZEP-B", "never orders a zero-stock listing");
      assert(i.sku.startsWith(channelCode.slice(0, 3).toUpperCase()));
    }
  }
  assertEquals(new Set(orders.map((o) => o.event.externalOrderId)).size, orders.length);
  // Some over-ask to exercise oversell protection, but rarely.
  const overAsk = orders.flatMap((o) => o.event.items).filter((i) => i.quantity > 2).length;
  assert(overAsk > 0 && overAsk < 30);
});

Deno.test("advanceOrders moves orders along by age and caps changes", () => {
  const now = new Date("2026-11-27T10:00:00Z");
  const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString();
  const changes = advanceOrders(
    [
      { id: "fresh", status: "accepted", updatedAt: ago(5) },
      { id: "old-acc", status: "accepted", updatedAt: ago(300) },
      { id: "old-disp", status: "dispatched", updatedAt: ago(600) },
    ],
    () => 0.5,
    now,
  );
  assertEquals(changes, [
    { id: "old-disp", status: "delivered", source: "simulator" },
    { id: "old-acc", status: "packed", source: "simulator" },
  ]);
  assertEquals(advanceOrders([{ id: "x", status: "accepted", updatedAt: ago(5) }], () => 0.01, now)[0].status, "cancelled");
});

// ------------------------------------------------------------------ handler

function fakeRepo() {
  const calls: string[] = [];
  const orders = new Map<string, { id: string; store_id: string; status: string }>();
  const pending = [
    { id: "l1", channel_id: "c-zep", channel_code: "zepto", channel_name: "Zepto", external_sku: "ZEP-A", published_qty: 4, price: 20, is_listed: true },
    { id: "l2", channel_id: "c-zep", channel_code: "zepto", channel_name: "Zepto", external_sku: "ZEP-B", published_qty: 0, price: 40, is_listed: true },
    { id: "l3", channel_id: "c-bli", channel_code: "blinkit", channel_name: "Blinkit", external_sku: "BLI-A", published_qty: 9, price: 21, is_listed: true },
  ];
  const repo: Repo = {
    getChannelSecret: async (code) => (code === "zepto" ? "s3cret" : null),
    ingestOrder: async (code, e) => {
      calls.push(`ingest:${code}:${e.externalOrderId}`);
      const key = `${code}:${e.externalOrderId}`;
      if (orders.has(key)) return { order_id: orders.get(key)!.id, status: "accepted", duplicate: true };
      orders.set(key, { id: `o${orders.size + 1}`, store_id: "11111111-1111-1111-1111-111111111111", status: "accepted" });
      return { order_id: orders.get(key)!.id, status: "accepted", duplicate: false };
    },
    findOrder: async (code, ext) => orders.get(`${code}:${ext}`) ?? null,
    updateOrderStatus: async (id, status, source) => {
      calls.push(`status:${id}:${status}:${source}`);
      for (const o of orders.values()) if (o.id === id) o.status = status;
    },
    getStoreIdByCode: async () => "11111111-1111-1111-1111-111111111111",
    getSimContext: async () => ctx,
    getOpenOrders: async () => [],
    getPendingListings: async () => pending.splice(0),
    completeSync: async (ids, ok, err) => void calls.push(`sync:${ids.join(",")}:${ok}${err ? `:${err}` : ""}`),
    logEvent: async (_s, _c, kind, msg) => void calls.push(`event:${kind}:${msg}`),
  };
  return { repo, calls, pending };
}

const env = (vars: Record<string, string> = {}) => ({ get: (k: string) => ({ SUPABASE_ANON_KEY: "anon", ...vars })[k] });
const STORE = "11111111-1111-1111-1111-111111111111";

async function signed(body: unknown, secret = "s3cret") {
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  return {
    body: raw,
    headers: { "x-darkstore-timestamp": ts, "x-darkstore-signature": `sha256=${await hmacHex(secret, `${ts}.${raw}`)}` },
  };
}

const order = { event: "order.created", order_id: "Z-9", store_code: "DS-01", items: [{ sku: "ZEP-A", quantity: 1 }] };

Deno.test("webhook: signed order is ingested once, then stock is pushed (sandbox)", async () => {
  const { repo, calls } = fakeRepo();
  const handle = createHandler(repo, env());
  const req = await signed(order);
  const r1 = await handle(new Request("http://x/channel-gateway/webhook/zepto", { method: "POST", ...req }));
  assertEquals(r1.status, 201);
  const r2 = await handle(new Request("http://x/channel-gateway/webhook/zepto", { method: "POST", ...(await signed(order)) }));
  assertEquals(r2.status, 200);
  assertEquals((await r2.json()).duplicate, true);
  assert(calls.includes("sync:l1,l2:true"));
  assert(calls.includes("event:sync:Pushed 3 stock updates to Zepto, Blinkit (sandbox)"));
});

Deno.test("webhook: bad signature, unknown channel and bad payload are refused", async () => {
  const { repo, calls } = fakeRepo();
  const handle = createHandler(repo, env());
  const forged = await signed(order, "attacker");
  assertEquals((await handle(new Request("http://x/channel-gateway/webhook/zepto", { method: "POST", ...forged }))).status, 401);
  assertEquals((await handle(new Request("http://x/channel-gateway/webhook/nope", { method: "POST", ...(await signed(order)) }))).status, 404);
  const bad = await signed({ event: "order.created", order_id: "Z" });
  assertEquals((await handle(new Request("http://x/channel-gateway/webhook/zepto", { method: "POST", ...bad }))).status, 400);
  assertEquals(calls.filter((c) => c.startsWith("ingest")).length, 0);
});

Deno.test("webhook: channel cancellation returns stock via status change", async () => {
  const { repo, calls } = fakeRepo();
  const handle = createHandler(repo, env());
  await handle(new Request("http://x/channel-gateway/webhook/zepto", { method: "POST", ...(await signed(order)) }));
  const res = await handle(new Request("http://x/channel-gateway/webhook/zepto", {
    method: "POST", ...(await signed({ event: "order.cancelled", order_id: "Z-9" })),
  }));
  assertEquals(res.status, 200);
  assert(calls.includes("status:o1:cancelled:channel"));
  assertEquals((await handle(new Request("http://x/channel-gateway/webhook/zepto", {
    method: "POST", ...(await signed({ event: "order.cancelled", order_id: "missing" })),
  }))).status, 404);
});

Deno.test("app routes require the API key and a store id", async () => {
  const { repo } = fakeRepo();
  const handle = createHandler(repo, env());
  const post = (path: string, body: unknown, key?: string) =>
    handle(new Request(`http://x/channel-gateway/${path}`, {
      method: "POST", body: JSON.stringify(body), headers: key ? { apikey: key } : {},
    }));
  assertEquals((await post("sync", { store_id: STORE })).status, 401);
  assertEquals((await post("sync", { store_id: "nope" }, "anon")).status, 400);
  const sync = await post("sync", { store_id: STORE }, "anon");
  assertEquals(sync.status, 200);
  assertEquals((await sync.json()).synced.length, 2);
});

Deno.test("simulate creates orders and syncs; can be disabled", async () => {
  const { repo, calls } = fakeRepo();
  const handle = createHandler(repo, env(), () => 42);
  const res = await handle(new Request("http://x/channel-gateway/simulate", {
    method: "POST", body: JSON.stringify({ store_id: STORE, orders: 3 }), headers: { authorization: "Bearer anon" },
  }));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.created.length, 3);
  assert(calls.filter((c) => c.startsWith("ingest:")).length === 3);

  const off = createHandler(repo, env({ SIMULATOR_ENABLED: "false" }));
  const r = await off(new Request("http://x/channel-gateway/simulate", {
    method: "POST", body: JSON.stringify({ store_id: STORE }), headers: { apikey: "anon" },
  }));
  assertEquals(r.status, 403);
});

Deno.test("live credentials without a connector mark listings as errored", async () => {
  const { repo, calls } = fakeRepo();
  const handle = createHandler(repo, env({ CHANNEL_ZEPTO_API_KEY: "k" }));
  await handle(new Request("http://x/channel-gateway/sync", {
    method: "POST", body: JSON.stringify({ store_id: STORE }), headers: { apikey: "anon" },
  }));
  assert(calls.includes("sync:l1,l2:false:No Zepto connector implemented yet"));
  assert(calls.includes("sync:l3:true"), "other channels still sync in sandbox");
  assert(calls.includes("event:sync_error:Zepto: stock push failed: No Zepto connector implemented yet"));
  assert(calls.includes("event:sync:Pushed 1 stock update to Blinkit (sandbox)"));
});

Deno.test("non-POST is rejected", async () => {
  const { repo } = fakeRepo();
  const res = await createHandler(repo, env())(new Request("http://x/channel-gateway/sync"));
  assertEquals(res.status, 405);
  await assertRejects(async () => { throw new Error("sanity"); });
});
