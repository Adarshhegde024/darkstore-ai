# DarkStore AI

An AI operations dashboard for a network of quick-commerce **dark stores**. It tracks live inventory, forecasts demand, raises alerts automatically, sizes purchase orders, and answers questions through an AI assistant that reads live store data.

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
| **AI assistant** | Streaming chat. The edge function sends the model a live snapshot of stock, 7- and 14-day sales, days of cover, open orders and alerts, so answers use real numbers. It is scoped to the selected store and also sees what other stores can spare for anything running low, so it can recommend transfers. |

## Architecture

```
React (Vite)
  ├─ hooks/useStoreData.ts   queries + one realtime channel + RPC actions
  ├─ lib/forecast.ts         forecasting & reorder maths (pure, unit-tested)
  ├─ lib/metrics.ts          KPIs & health score (pure, unit-tested)
  ├─ lib/network.ts          per-store summaries + transfer suggestions (unit-tested)
  ├─ hooks/useStores.tsx     selected store (URL + localStorage)
  └─ components/…            dashboard, dialogs (shared StoreDialogsProvider)
Supabase
  ├─ tables: stores, products, sales, orders, alerts (all store-scoped)
  │  view: daily_product_sales (IST days, per store)
  ├─ RPCs: adjust_product_stock, record_sale, create_purchase_orders,
  │        receive_order, cancel_order, upsert_product, resolve_alert,
  │        create_store, transfer_stock
  ├─ triggers: sync_product_alerts (stock/expiry), refresh_demand_signals (sales)
  └─ edge function: ai-assistant-chat (context builder → AI gateway, SSE stream)
```

Security model: anyone can **read**, but there are no direct table writes. Every write goes through the `SECURITY DEFINER` RPCs above, which validate their inputs.

## Getting started

```sh
npm install
cp .env.example .env   # fill in your Supabase project values
npm run dev            # http://localhost:8080
```

Database: apply the migrations in `supabase/migrations` (Lovable applies them automatically, or run `supabase db push`). The `core_operations` migration seeds 28 days of demo sales. The `multi_store` migration moves existing data into store **DS-01** and adds a second demo store, **DS-02**, with a different stock and demand profile.

Edge function secrets: `LOVABLE_API_KEY` (required). Optional: `AI_MODEL` (default `google/gemini-2.5-flash`) and `AI_GATEWAY_URL`. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are injected by Supabase.

## Scripts

| Command | |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (Vitest): forecasting, metrics, network/transfers, SSE parser |
| `npm run lint` | ESLint |

## Roadmap

- Staff authentication with roles (manager vs picker) and RLS scoped to the stores each user can access
- Per-store time zones (today all stores use IST)
- Supplier catalogue with per-supplier lead times and minimum order quantities
- POS / order-management integration to feed `sales` automatically
- Scheduled job (pg_cron) to refresh expiry and demand alerts nightly
