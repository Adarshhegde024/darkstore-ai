# DarkStore AI

An AI operations dashboard for quick-commerce **dark stores**. It tracks live inventory, forecasts demand, raises alerts automatically, sizes purchase orders, and answers questions through an AI assistant that reads live store data.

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
| **AI assistant** | Streaming chat. The edge function sends the model a live snapshot of stock, 7- and 14-day sales, days of cover, open orders and alerts, so answers use real numbers. |

## Architecture

```
React (Vite)
  ├─ hooks/useStoreData.ts   queries + one realtime channel + RPC actions
  ├─ lib/forecast.ts         forecasting & reorder maths (pure, unit-tested)
  ├─ lib/metrics.ts          KPIs & health score (pure, unit-tested)
  └─ components/…            dashboard, dialogs (shared StoreDialogsProvider)
Supabase
  ├─ tables: products, sales, orders, alerts   view: daily_product_sales (IST days)
  ├─ RPCs: adjust_product_stock, record_sale, create_purchase_orders,
  │        receive_order, cancel_order, upsert_product, resolve_alert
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

Database: apply the migrations in `supabase/migrations` (Lovable applies them automatically, or run `supabase db push`). The `core_operations` migration seeds 28 days of demo sales if the `sales` table is empty.

Edge function secrets: `LOVABLE_API_KEY` (required). Optional: `AI_MODEL` (default `google/gemini-2.5-flash`) and `AI_GATEWAY_URL`. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are injected by Supabase.

## Scripts

| Command | |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (Vitest): forecasting, metrics, SSE parser |
| `npm run lint` | ESLint |

## Roadmap

- Staff authentication with roles (manager vs picker) and RLS scoped to a store
- Multi-store support (`store_id` on every table)
- Supplier catalogue with per-supplier lead times and minimum order quantities
- POS / order-management integration to feed `sales` automatically
- Scheduled job (pg_cron) to refresh expiry and demand alerts nightly
