import {
  HISTORY_DAYS,
  LEAD_TIME_DAYS,
  buildSeries,
  daysUntil,
  type DailySales,
  type ProductInsight,
  type ProductLite,
} from "./forecast";

export interface AlertLite {
  id: string;
  type: string;
  is_resolved: boolean | null;
}

export interface HealthBreakdown {
  score: number;
  label: "Excellent" | "Good" | "Fair" | "Needs attention";
  availability: number;
  freshness: number;
  coverage: number;
  accuracy: number | null;
}

export interface DashboardMetrics {
  unitsLast7: number;
  unitsPrev7: number;
  unitsWowPct: number | null;
  revenueLast7: number;
  inventoryValue: number;
  skuCount: number;
  belowThreshold: number;
  stockouts: number;
  activeAlerts: number;
  criticalAlerts: number;
  health: HealthBreakdown;
  categoryTrend: { category: string; pct: number } | null;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 100);

export function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function healthLabel(score: number): HealthBreakdown["label"] {
  if (score >= 85) return "Excellent";
  if (score >= 70) return "Good";
  if (score >= 50) return "Fair";
  return "Needs attention";
}

/**
 * Store health = weighted blend of
 *   availability (SKUs at/above reorder threshold)   40%
 *   coverage     (SKUs with > lead-time + 1 days of stock) 25%
 *   freshness    (stocked SKUs not expiring within 7 days) 20%
 *   accuracy     (back-tested forecast accuracy)          15%
 * When accuracy is unknown its weight is redistributed.
 */
export function computeHealth(
  products: ProductLite[],
  insights: Map<string, ProductInsight>,
  accuracy: number | null,
  now: Date = new Date(),
): HealthBreakdown {
  const n = products.length;
  const availability = pct(products.filter((p) => p.stock >= p.reorder_threshold).length, n);
  const coverage = pct(
    products.filter((p) => (insights.get(p.id)?.daysOfCover ?? Infinity) > LEAD_TIME_DAYS + 1).length,
    n,
  );
  const stocked = products.filter((p) => p.stock > 0);
  const freshness = pct(
    stocked.filter((p) => !p.expiry_date || daysUntil(p.expiry_date, now) > 7).length,
    stocked.length,
  );

  const parts: [number, number][] = [
    [availability, 0.4],
    [coverage, 0.25],
    [freshness, 0.2],
  ];
  if (accuracy !== null) parts.push([accuracy, 0.15]);
  const weight = parts.reduce((a, [, w]) => a + w, 0);
  const score = n === 0 ? 0 : Math.round(parts.reduce((a, [v, w]) => a + v * w, 0) / weight);

  return { score, label: healthLabel(score), availability, freshness, coverage, accuracy };
}

export function computeDashboardMetrics(
  products: ProductLite[],
  daily: DailySales[],
  insights: Map<string, ProductInsight>,
  alerts: AlertLite[],
  accuracy: number | null,
  today: string,
  now: Date = new Date(),
): DashboardMetrics {
  const known = new Set(products.map((p) => p.id));
  const series = buildSeries(daily, today, HISTORY_DAYS, known);
  const unitsLast7 = series.slice(-7).reduce((a, b) => a + b, 0);
  const unitsPrev7 = series.slice(-14, -7).reduce((a, b) => a + b, 0);

  const weekAgo = new Date(`${today}T00:00:00Z`);
  weekAgo.setUTCDate(weekAgo.getUTCDate() - 7);
  const weekAgoKey = weekAgo.toISOString().slice(0, 10);
  const revenueLast7 = daily
    .filter((d) => known.has(d.product_id) && d.day >= weekAgoKey && d.day < today)
    .reduce((a, d) => a + (Number(d.revenue) || 0), 0);

  // Category with the strongest week-over-week growth (ignoring tiny volumes).
  const cat = new Map<string, { last: number; prev: number }>();
  for (const p of products) {
    const ins = insights.get(p.id);
    if (!ins) continue;
    const c = cat.get(p.category) ?? { last: 0, prev: 0 };
    c.last += ins.unitsLast7;
    c.prev += ins.unitsPrev7;
    cat.set(p.category, c);
  }
  let categoryTrend: DashboardMetrics["categoryTrend"] = null;
  for (const [category, { last, prev }] of cat) {
    if (prev < 50) continue;
    const change = pctChange(last, prev);
    if (change !== null && (!categoryTrend || Math.abs(change) > Math.abs(categoryTrend.pct))) {
      categoryTrend = { category, pct: change };
    }
  }

  const open = alerts.filter((a) => !a.is_resolved);

  return {
    unitsLast7,
    unitsPrev7,
    unitsWowPct: pctChange(unitsLast7, unitsPrev7),
    revenueLast7,
    inventoryValue: products.reduce((a, p) => a + p.stock * Number(p.price), 0),
    skuCount: products.length,
    belowThreshold: products.filter((p) => p.stock < p.reorder_threshold).length,
    stockouts: products.filter((p) => p.stock === 0).length,
    activeAlerts: open.length,
    criticalAlerts: open.filter((a) => a.type === "critical").length,
    health: computeHealth(products, insights, accuracy, now),
    categoryTrend,
  };
}

export const formatINR = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

export const formatCover = (days: number) =>
  !Number.isFinite(days) ? "No recent sales" : days < 1 ? "< 1 day" : `${days.toFixed(days < 10 ? 1 : 0)} days`;
