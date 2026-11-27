# DarkStore AI

An AI-powered **omnichannel inventory hub** for a network of quick-commerce dark stores: one stock pool per store, sold live on Swiggy Instamart, Blinkit (Zomato), Zepto, Flipkart Minutes, Amazon Now, BigBasket and your own app. It tracks live inventory, forecasts demand, raises alerts automatically, sizes purchase orders, and answers questions through an AI assistant that reads live store data.

**Stack:** React 18 · TypeScript · Vite · Tailwind + shadcn/ui · TanStack Query · Supabase (Postgres, Realtime, Edge Functions) · Gemini 2.5 Flash via the Lovable AI gateway

Lovable project: https://lovable.dev/projects/26be0665-6833-4d1c-a87f-01daa52df49e

## Features

| Area | What it does |
| --- | --- |
| **Live dashboard** | Units sold (7 days, week over week), inventory value, 7-day revenue, SKUs below threshold, active and critical alerts. All computed from the database and updated over Supabase Realtime. |
| **Demand forecast** | 7-day store forecast from 28 days of sales. Uses a day-of-week seasonal index (classical decomposition) and a damped trend. Confidence comes from recent volatility; accuracy is back-tested on the last 7 days (1 − WAPE). |
| **Store health score** | Weighted blend of availability (40%), coverage (25%), freshness (20%) and forecast accuracy (15%), with a generated insight. |
| **Inventory** | Search and filter by category or status; status shows critical, expired, low, expiring or healthy; days of cover; AI reorder quantity per SKU; add and edit products. |
| **Alert engine** (DB triggers) | Critical (≤ 5 units), low stock (below threshold, unless already on order), expiry (≤ 4 days or expired), and demand-spike insights (last 3 days ≥ 30% above baseline). Alerts open and resolve themselves as stock changes. |
| **Purchase orders** | AI-suggested quantities that cover a 2-day lead time plus 7 days of demand. Orders are created as *pending* and add stock when received; they can be cancelled. |
| **Stock movements** | Restock, signed adjustment with a reason, and record sale. All go through atomic, validated database functions, so stock never goes negative and concurrent updates aren't lost. |
| **Multi-store** | Every product, sale, order and alert belongs to a store. A header switcher changes store; the choice is kept in the URL (`?store=DS-02`, shareable) and remembered between visits. Live updates are filtered to the selected store. New stores can be added from the app. |
| **Network view** (`/network`) | Side-by-side comparison of stores: health score, units sold and week-over-week change, forecast, inventory value, SKUs below threshold, alerts. |
| **Inter-store transfers** | AI transfer suggestions match the same SKU across stores. Spare stock in one store covers a shortage in another, while the sending store keeps its threshold plus about 9 days of its own demand. Transfers run in one atomic step, and the SKU is created in the receiving store if it isn't listed there. |
| **Channel Hub** (`/channels`) | One shared stock pool per store, sold on every channel at once. Each listing's published quantity is recalculated in the database the instant stock changes (stock minus that channel's safety buffer) and pushed to every channel. Includes a live order feed from all channels with pack, dispatch, deliver and cancel actions, per-channel gross / commission / net and revenue share, a product × channel listing grid with sync status, and a sync activity log. |
| **Channel orders** | `ingest_channel_order` is **atomic** (an order either reserves all its stock or is rejected), **idempotent** (a channel retrying the same order id never double-counts) and **oversell-safe** (stock is checked and decremented in one statement). Cancelling returns stock to the shared pool and re-publishes it to every channel. Paused channels show 0 and reject new orders. |
| **Channel gateway** (edge function) | `POST /channel-gateway/webhook/{channel}`: HMAC-SHA256-signed order webhooks with replay protection and a per-channel adapter. `POST /sync`: pushes pending stock levels. `POST /simulate`: a live order generator (Start live orders) so the whole flow can be demoed without partner credentials. |
| **AI assistant** | Streaming chat. The edge function sends the model a live snapshot of stock, 7- and 14-day sales, days of cover, open orders and alerts, so answers use real numbers. It is scoped to the selected store and also sees what other stores can spare for anything running low, so it can recommend transfers. It also knows the store's channel mix, commissions, today's channel orders and rejection reasons. |

## Architecture

```
React (Vite)
  ├─ hooks/useStoreData.ts   queries + one realtime channel + RPC actions
  ├─ lib/forecast.ts         forecasting & reorder maths (pure, unit-tested)
  ├─ lib/metrics.ts          KPIs & health score (pure, unit-tested)
  ├─ lib/network.ts          per-store summaries + transfer suggestions (unit-tested)
  ├─ lib/channels.ts         channel mix, commissions, order stats (unit-tested)
  ├─ hooks/useChannels.ts    channel data, batched realtime, gateway calls
  ├─ hooks/useStores.tsx     selected store (URL + localStorage)
  └─ components/…            dashboard, dialogs (shared StoreDialogsProvider)
Supabase
  ├─ tables: stores, products, sales, orders, alerts (all store-scoped)
  │  view: daily_product_sales (IST days, per store)
  ├─ RPCs: adjust_product_stock, record_sale, create_purchase_orders,
  │        receive_order, cancel_order, upsert_product, resolve_alert,
  │        create_store, transfer_stock
  ├─ triggers: sync_product_alerts (stock/expiry), refresh_demand_signals (sales)
  ├─ channels: channels, channel_secrets (server-only), store_channels (live + buffer),
  │  channel_listings (auto published_qty + sync status), channel_orders(+items), channel_events
  ├─ RPCs: ingest_channel_order (service role only), update_channel_order_status,
  │        set_store_channel, set_listing, complete_listing_sync (service role only)
  ├─ edge function: channel-gateway (webhooks · stock sync · simulator; Deno-tested)
  └─ edge function: ai-assistant-chat (context builder → AI gateway, SSE stream)

Order flow:  channel webhook ─► gateway (verify HMAC, adapter) ─► ingest_channel_order
             ─► stock −n (shared pool) ─► every listing recomputed ─► gateway pushes stock
             to every channel ─► dashboards update over Realtime
```

Security model: anyone can **read**, but there are no direct table writes. Every write goes through the `SECURITY DEFINER` RPCs above, which validate their inputs.

## Getting started

```sh
npm install
cp .env.example .env   # fill in your Supabase project values
npm run dev            # http://localhost:8080
```

Database: apply the migrations in `supabase/migrations` (Lovable applies them automatically, or run `supabase db push`). The `core_operations` migration seeds 28 days of demo sales. The `multi_store` migration moves existing data into store **DS-01** and adds a second demo store, **DS-02**, with a different stock and demand profile.

Edge function secrets: `LOVABLE_API_KEY` (required). For `channel-gateway`: `SIMULATOR_ENABLED` (default `true`; set `false` in production) and `CHANNEL_<CODE>_API_KEY` per channel once a real connector exists. Optional: `AI_MODEL` (default `google/gemini-2.5-flash`) and `AI_GATEWAY_URL`. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are injected by Supabase.

## Scripts

| Command | |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (Vitest): forecasting, metrics, network/transfers, channels, SSE parser |
| `npm run test:functions` | Edge function tests (Deno): signatures, adapters, simulator, gateway routes |
| `npm run lint` | ESLint |

## Connecting real channels

Swiggy, Blinkit, Zepto, Flipkart, Amazon and BigBasket each give inventory and order APIs only to approved sellers. Each has its own credentials and payload format. The hub is built for that:

1. Get partner / seller API access from the channel (or use an integration middleware that already has it).
2. Point the channel's order webhook at `…/functions/v1/channel-gateway/webhook/<channel_code>`. If the channel can't sign requests in DarkStore format, implement `parse()` for its format in `supabase/functions/channel-gateway/lib.ts` (`adapters`).
3. Implement `pushInventory()` for the channel and set the `CHANNEL_<CODE>_API_KEY` secret. Until then, stock pushes run in **sandbox** mode, and a channel with credentials but no connector is marked as a sync **error** rather than silently "synced".
4. Commission rates in the `channels` table are placeholders. Set them to your contract terms.

## Roadmap

- Real channel connectors (see above)
- Per-channel price rules and automatic buffer tuning from oversell / rejection history
- Staff authentication with roles (manager vs picker) and RLS scoped to the stores each user can access
- Per-store time zones (today all stores use IST)
- Supplier catalogue with per-supplier lead times and minimum order quantities
- POS / order-management integration to feed `sales` automatically
- Scheduled job (pg_cron) to refresh expiry and demand alerts nightly
