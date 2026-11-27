/**
 * Omnichannel analytics (pure, unit tested).
 */
import { addDays } from "./forecast";
import { pctChange } from "./metrics";

export interface ChannelLite {
  id: string;
  code: string;
  name: string;
  color: string;
  commission_pct: number;
  kind: string;
}

export interface ChannelDaily {
  channel_id: string | null;
  day: string;
  units: number;
  revenue: number;
}

export interface ChannelOrderLite {
  channel_id: string;
  status: string;
  total: number;
  placed_at: string;
  delivered_at: string | null;
}

export interface ChannelBreakdownRow {
  channel: ChannelLite;
  units: number;
  revenue: number;
  commission: number;
  net: number;
  sharePct: number;
  unitsWowPct: number | null;
}

/** Same rule as the database's channel_available_qty(). */
export function channelAvailableQty(stock: number, bufferPct: number, bufferUnits: number): number {
  return Math.max(0, Math.floor((Math.max(stock, 0) * (100 - bufferPct)) / 100) - bufferUnits);
}

/** Units, revenue, commission and net payout per channel over the last `days` full days. */
export function channelBreakdown(
  channels: ChannelLite[],
  daily: ChannelDaily[],
  today: string,
  days = 7,
): ChannelBreakdownRow[] {
  const start = addDays(today, -days);
  const prevStart = addDays(today, -2 * days);
  const cur = new Map<string, { units: number; revenue: number }>();
  const prev = new Map<string, number>();
  for (const d of daily) {
    if (!d.channel_id || d.day >= today) continue;
    if (d.day >= start) {
      const c = cur.get(d.channel_id) ?? { units: 0, revenue: 0 };
      c.units += Number(d.units) || 0;
      c.revenue += Number(d.revenue) || 0;
      cur.set(d.channel_id, c);
    } else if (d.day >= prevStart) {
      prev.set(d.channel_id, (prev.get(d.channel_id) ?? 0) + (Number(d.units) || 0));
    }
  }
  const totalRevenue = [...cur.values()].reduce((a, c) => a + c.revenue, 0);
  return channels
    .map((channel) => {
      const c = cur.get(channel.id) ?? { units: 0, revenue: 0 };
      const commission = (c.revenue * Number(channel.commission_pct)) / 100;
      return {
        channel,
        units: c.units,
        revenue: c.revenue,
        commission,
        net: c.revenue - commission,
        sharePct: totalRevenue > 0 ? Math.round((c.revenue / totalRevenue) * 1000) / 10 : 0,
        unitsWowPct: pctChange(c.units, prev.get(channel.id) ?? 0),
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export interface OrderStats {
  orders: number;
  accepted: number;
  rejected: number;
  cancelled: number;
  open: number;
  revenue: number;
  fillRatePct: number | null;
  avgDeliveryMin: number | null;
  byChannel: Map<string, number>;
}

/** Live order stats for orders placed since `sinceIso` (e.g. today's midnight IST). */
export function orderStats(orders: ChannelOrderLite[], sinceIso: string): OrderStats {
  const since = new Date(sinceIso).getTime();
  const todays = orders.filter((o) => new Date(o.placed_at).getTime() >= since);
  const count = (s: string[]) => todays.filter((o) => s.includes(o.status)).length;
  const fulfilled = ["accepted", "packed", "dispatched", "delivered"];
  const accepted = count([...fulfilled, "cancelled"]);
  const rejected = count(["rejected"]);
  const deliveries = todays
    .filter((o) => o.status === "delivered" && o.delivered_at)
    .map((o) => (new Date(o.delivered_at!).getTime() - new Date(o.placed_at).getTime()) / 60000)
    .filter((m) => m >= 0);
  const byChannel = new Map<string, number>();
  for (const o of todays) byChannel.set(o.channel_id, (byChannel.get(o.channel_id) ?? 0) + 1);
  return {
    orders: todays.length,
    accepted,
    rejected,
    cancelled: count(["cancelled"]),
    open: count(["accepted", "packed", "dispatched"]),
    revenue: todays.filter((o) => fulfilled.includes(o.status)).reduce((a, o) => a + Number(o.total), 0),
    fillRatePct: accepted + rejected > 0 ? Math.round((accepted / (accepted + rejected)) * 1000) / 10 : null,
    avgDeliveryMin: deliveries.length ? Math.round((deliveries.reduce((a, b) => a + b, 0) / deliveries.length) * 10) / 10 : null,
    byChannel,
  };
}

/** Midnight in the store's time zone (IST, +05:30) for a store-local day key. */
export const storeMidnightIso = (dayKey: string) => new Date(`${dayKey}T00:00:00+05:30`).toISOString();

export const NEXT_STATUS: Record<string, { status: string; label: string } | undefined> = {
  accepted: { status: "packed", label: "Mark packed" },
  packed: { status: "dispatched", label: "Dispatch" },
  dispatched: { status: "delivered", label: "Delivered" },
};

export const canCancel = (status: string) => status === "accepted" || status === "packed";
