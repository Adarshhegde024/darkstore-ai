import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sparkles } from "lucide-react";
import type { DashboardMetrics } from "@/lib/metrics";
import type { StoreForecast } from "@/lib/forecast";

const labelClass: Record<string, string> = {
  Excellent: "bg-success text-success-foreground",
  Good: "bg-success/80 text-success-foreground",
  Fair: "bg-warning text-warning-foreground",
  "Needs attention": "bg-destructive text-destructive-foreground",
};

const barClass = (v: number) => (v >= 85 ? "bg-success" : v >= 60 ? "bg-warning" : "bg-destructive");

interface Props {
  metrics: DashboardMetrics;
  forecast: StoreForecast;
}

function buildInsight({ metrics, forecast }: Props): string {
  const parts: string[] = [];
  if (metrics.categoryTrend) {
    const { category, pct } = metrics.categoryTrend;
    parts.push(`${category} sales ${pct >= 0 ? "grew" : "fell"} ${Math.abs(pct)}% week over week.`);
  }
  if (metrics.belowThreshold > 0) {
    parts.push(
      `${metrics.belowThreshold} SKU${metrics.belowThreshold === 1 ? " is" : "s are"} below reorder threshold. Generate purchase orders to protect availability.`,
    );
  } else if (forecast.weekendLiftPct && forecast.weekendLiftPct > 10 && forecast.topCategories[0]) {
    parts.push(`Expect a ${forecast.weekendLiftPct}% weekend lift. Give ${forecast.topCategories[0].category} extra shelf space.`);
  }
  if (metrics.health.freshness < 100) {
    parts.push("Some stock is close to expiry. Consider a promotion to clear it.");
  }
  return parts.join(" ") || "Inventory is balanced against forecast demand. No action needed.";
}

const StoreHealthCard = (props: Props) => {
  const { health } = props.metrics;
  const rows: [string, number | null, string][] = [
    ["Inventory Availability", health.availability, "SKUs at or above reorder threshold"],
    ["Stock Coverage", health.coverage, "SKUs that will last until a new order lands"],
    ["Stock Freshness", health.freshness, "Stocked SKUs not expiring within 7 days"],
    ["Demand Prediction Accuracy", health.accuracy, "Back-tested on the last 7 days"],
  ];

  return (
    <Card className="border-primary/30 bg-gradient-ai p-6 shadow-glow-ai">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary-foreground" />
            <h3 className="text-lg font-semibold text-primary-foreground">AI Store Health Summary</h3>
          </div>
          <Badge className={labelClass[health.label]}>{health.label}</Badge>
        </div>
        <div className="text-right">
          <p className="text-3xl font-bold text-primary-foreground">{health.score}/100</p>
          <p className="mt-1 text-xs text-primary-foreground/80">Computed live from stock and sales</p>
        </div>
      </div>

      <div className="space-y-3 rounded-lg bg-background/10 p-4 backdrop-blur-sm">
        {rows.map(([label, value, hint]) => (
          <div key={label} title={hint}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="text-primary-foreground/90">{label}</span>
              <span className="font-semibold text-primary-foreground">{value === null ? "—" : `${Math.round(value)}%`}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-background/30">
              <div className={`h-2 rounded-full transition-all ${value === null ? "" : barClass(value)}`} style={{ width: `${value ?? 0}%` }} />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-lg border border-primary-foreground/10 bg-background/20 p-3">
        <p className="text-sm text-primary-foreground/90">
          <span className="font-semibold">AI Insight:</span> {buildInsight(props)}
        </p>
      </div>
    </Card>
  );
};

export default StoreHealthCard;
