/**
 * DarkStore AI forecasting engine.
 *
 * Pure functions (no I/O) so they can be unit tested and reused.
 * Model: day-of-week seasonal index × damped-trend level, fitted on the
 * last 28 days of daily unit sales. Accuracy is measured by back-testing
 * the same model on the most recent 7 days (1 − WAPE).
 */

export const STORE_TZ = "Asia/Kolkata";
export const HISTORY_DAYS = 28;
export const HORIZON_DAYS = 7;
/** Supplier lead time assumed when sizing purchase orders. */
export const LEAD_TIME_DAYS = 2;
/** Days of demand a purchase order should cover once it lands. */
export const TARGET_COVER_DAYS = 7;
/** Stock at or below this is "critical" (matches the database alert engine). */
export const CRITICAL_STOCK = 5;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export interface ProductLite {
  id: string;
  name: string;
  category: string;
  stock: number;
  reorder_threshold: number;
  price: number;
  expiry_date: string | null;
  demand_level?: string | null;
}

export interface DailySales {
  product_id: string;
  /** Store-local calendar day, YYYY-MM-DD */
  day: string;
  units: number;
  revenue?: number;
}

export interface ForecastPoint {
  day: string;
  label: string;
  units: number;
  confidence: number;
}

export type StockStatus = "critical" | "expired" | "low" | "expiring" | "healthy";

export interface ProductInsight {
  id: string;
  avgDaily: number;
  unitsLast7: number;
  unitsPrev7: number;
  forecast7: number;
  daysOfCover: number;
  suggestedOrderQty: number;
  status: StockStatus;
}

// ---------------------------------------------------------------- dates

/** Store-local day key (YYYY-MM-DD) for an instant. */
export function storeDayKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: STORE_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function addDays(dayKey: string, n: number): string {
  const d = new Date(`${dayKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(dayKey: string): number {
  return new Date(`${dayKey}T00:00:00Z`).getUTCDay();
}

export function weekdayLabel(dayKey: string): string {
  return WEEKDAYS[weekdayOf(dayKey)];
}

export const isWeekend = (dayKey: string) => {
  const w = weekdayOf(dayKey);
  return w === 0 || w === 6;
};

// ---------------------------------------------------------------- helpers

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function stdDev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
}

/**
 * Dense daily series (oldest first) for the `days` days before `endExclusive`.
 * Missing days are 0. Optionally restricted to a set of products.
 */
export function buildSeries(
  daily: DailySales[],
  endExclusive: string,
  days: number,
  productIds?: Set<string> | string,
): number[] {
  const filter =
    typeof productIds === "string" ? new Set([productIds]) : productIds;
  const start = addDays(endExclusive, -days);
  const index = new Map<string, number>();
  for (let i = 0; i < days; i++) index.set(addDays(start, i), i);
  const series = new Array<number>(days).fill(0);
  for (const row of daily) {
    if (filter && !filter.has(row.product_id)) continue;
    const i = index.get(row.day);
    if (i !== undefined) series[i] += Number(row.units) || 0;
  }
  return series;
}

// ---------------------------------------------------------------- model

/**
 * Forecast `horizon` days starting at `firstDay`, given `history` whose last
 * element is the day before `firstDay`.
 */
export function forecastSeries(
  history: number[],
  firstDay: string,
  horizon: number = HORIZON_DAYS,
): ForecastPoint[] {
  const n = history.length;
  const days = Array.from({ length: horizon }, (_, h) => addDays(firstDay, h));
  const overall = mean(history);

  if (n === 0 || overall === 0) {
    return days.map((day) => ({ day, label: weekdayLabel(day), units: 0, confidence: 0 }));
  }

  const histDay = (i: number) => addDays(firstDay, i - n);

  // Seasonal index per weekday via classical decomposition: ratio of each day
  // to its centred 7-day moving average (removes trend), averaged by weekday.
  const ratios: number[][] = Array.from({ length: 7 }, () => []);
  for (let i = 3; i < n - 3; i++) {
    const ma = mean(history.slice(i - 3, i + 4));
    if (ma > 0) ratios[weekdayOf(histDay(i))].push(history[i] / ma);
  }
  const raw = ratios.map((r) => (r.length >= 2 ? mean(r) : 1));
  const norm = mean(raw) || 1;
  const seasonal = raw.map((s) => s / norm);

  const deseason = history.map((v, i) => v / (seasonal[weekdayOf(histDay(i))] || 1));
  const last7 = deseason.slice(-7);
  const prev7 = deseason.slice(-14, -7);
  const trendPerDay = prev7.length === 7 ? (mean(last7) - mean(prev7)) / 7 : 0;
  // mean(last7) is centred 3 days before the last observation; roll it forward.
  const level = mean(last7) + trendPerDay * 3;
  const DAMPING = 0.5;

  // Volatility of the de-seasonalised, de-trended recent history.
  const recent = deseason.slice(-14);
  const residuals = recent.map((v, i) => v - (level - trendPerDay * (recent.length - 1 - i)));
  const cv = level > 0 ? stdDev(residuals) / level : 1;

  return days.map((day, h) => {
    const base = Math.max(0, level + trendPerDay * (h + 1) * DAMPING);
    const units = Math.round(base * seasonal[weekdayOf(day)]);
    const confidence = Math.round(clamp(100 * (1 - cv) - h * 0.7, 50, 98));
    return { day, label: weekdayLabel(day), units, confidence };
  });
}

/**
 * Back-test: fit on everything but the last 7 days, forecast those 7 days,
 * and return accuracy as a percentage (100 × (1 − WAPE)). Null if too little data.
 */
export function backtestAccuracy(history: number[], firstDay: string): number | null {
  if (history.length < 14) return null;
  const train = history.slice(0, -7);
  const actual = history.slice(-7);
  const actualTotal = sum(actual);
  if (actualTotal === 0) return null;
  const predicted = forecastSeries(train, addDays(firstDay, -7), 7).map((p) => p.units);
  const absErr = sum(actual.map((a, i) => Math.abs(a - predicted[i])));
  return Math.round(clamp(1 - absErr / actualTotal, 0, 1) * 1000) / 10;
}

// ---------------------------------------------------------------- products

export function daysUntil(isoDate: string, now: Date = new Date()): number {
  return Math.ceil((new Date(isoDate).getTime() - now.getTime()) / 86_400_000);
}

export function getStockStatus(p: ProductLite, now: Date = new Date()): StockStatus {
  if (p.stock <= CRITICAL_STOCK) return "critical";
  if (p.expiry_date && new Date(p.expiry_date).getTime() < now.getTime()) return "expired";
  if (p.stock < p.reorder_threshold) return "low";
  if (p.expiry_date && daysUntil(p.expiry_date, now) <= 7) return "expiring";
  return "healthy";
}

/** Order size that restores the reorder threshold and covers lead time + target cover. */
export function suggestOrderQty(p: ProductLite, avgDaily: number): number {
  const target = Math.max(
    p.reorder_threshold + Math.ceil(avgDaily * LEAD_TIME_DAYS),
    Math.ceil(avgDaily * (LEAD_TIME_DAYS + TARGET_COVER_DAYS)),
  );
  const qty = target - p.stock;
  return qty > 0 ? Math.ceil(qty / 5) * 5 : 0;
}

export function buildProductInsights(
  products: ProductLite[],
  daily: DailySales[],
  today: string,
  now: Date = new Date(),
): Map<string, ProductInsight> {
  const out = new Map<string, ProductInsight>();
  for (const p of products) {
    const series = buildSeries(daily, today, HISTORY_DAYS, p.id);
    const avgDaily = mean(series.slice(-14));
    const forecast7 = sum(forecastSeries(series, today).map((f) => f.units));
    out.set(p.id, {
      id: p.id,
      avgDaily,
      unitsLast7: sum(series.slice(-7)),
      unitsPrev7: sum(series.slice(-14, -7)),
      forecast7,
      daysOfCover: avgDaily > 0 ? p.stock / avgDaily : Infinity,
      suggestedOrderQty: suggestOrderQty(p, avgDaily),
      status: getStockStatus(p, now),
    });
  }
  return out;
}

// ---------------------------------------------------------------- store

export interface StoreForecast {
  points: ForecastPoint[];
  avgConfidence: number;
  accuracy: number | null;
  weekendLiftPct: number | null;
  topCategories: { category: string; units: number }[];
  totalUnits: number;
}

export function buildStoreForecast(
  products: ProductLite[],
  daily: DailySales[],
  insights: Map<string, ProductInsight>,
  today: string,
): StoreForecast {
  const known = new Set(products.map((p) => p.id));
  const history = buildSeries(daily, today, HISTORY_DAYS, known);
  const points = forecastSeries(history, today);

  const weekend = points.filter((p) => isWeekend(p.day)).map((p) => p.units);
  const weekday = points.filter((p) => !isWeekend(p.day)).map((p) => p.units);
  const weekendLiftPct =
    weekend.length && weekday.length && mean(weekday) > 0
      ? Math.round((mean(weekend) / mean(weekday) - 1) * 100)
      : null;

  const byCategory = new Map<string, number>();
  for (const p of products) {
    const f = insights.get(p.id)?.forecast7 ?? 0;
    byCategory.set(p.category, (byCategory.get(p.category) ?? 0) + f);
  }
  const topCategories = [...byCategory.entries()]
    .map(([category, units]) => ({ category, units }))
    .filter((c) => c.units > 0)
    .sort((a, b) => b.units - a.units)
    .slice(0, 3);

  const withSignal = points.filter((p) => p.confidence > 0);
  return {
    points,
    avgConfidence: withSignal.length ? Math.round(mean(withSignal.map((p) => p.confidence))) : 0,
    accuracy: backtestAccuracy(history, today),
    weekendLiftPct,
    topCategories,
    totalUnits: sum(points.map((p) => p.units)),
  };
}
