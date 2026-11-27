import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TrendingUp, Brain } from "lucide-react";
import { isWeekend, storeDayKey, type StoreForecast } from "@/lib/forecast";

function recommendation(f: StoreForecast): string {
  if (f.totalUnits === 0) return "Not enough sales history yet. Record sales to enable forecasting.";
  const cats = f.topCategories.map((c) => c.category).join(", ");
  const peak = f.points.reduce((a, b) => (b.units > a.units ? b : a));
  const parts: string[] = [];
  if (f.weekendLiftPct !== null && f.weekendLiftPct > 10) {
    parts.push(`Weekend spike expected (+${f.weekendLiftPct}% vs weekday average).`);
  } else {
    parts.push(`Peak day: ${peak.label} (~${peak.units} units).`);
  }
  if (cats) parts.push(`Top categories: ${cats}.`);
  if (f.weekendLiftPct !== null && f.weekendLiftPct > 10) parts.push("Pre-stock fast movers by Friday afternoon.");
  return parts.join(" ");
}

const DemandForecast = ({ forecast }: { forecast: StoreForecast }) => {
  const max = Math.max(1, ...forecast.points.map((d) => d.units));
  const today = storeDayKey();

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Brain className="h-5 w-5 text-primary" />
            AI Demand Forecast
          </h3>
          <p className="text-sm text-muted-foreground">
            Next 7 days · {forecast.totalUnits.toLocaleString("en-IN")} units forecast from 28 days of sales
          </p>
        </div>
        <Badge className="border-primary/30 bg-primary/20 text-primary" title="Model confidence, from recent volatility">
          <TrendingUp className="mr-1 h-3 w-3" />
          {forecast.avgConfidence}% avg confidence
        </Badge>
      </div>

      <div className="space-y-4">
        {forecast.points.map((item) => (
          <div key={item.day} className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-foreground">
                {item.day === today ? "Today" : item.label}
                {isWeekend(item.day) && <span className="ml-2 text-xs text-muted-foreground">weekend</span>}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-muted-foreground">{item.units} units</span>
                <span className="text-xs font-semibold text-primary">{item.confidence}%</span>
              </div>
            </div>
            <div className="relative h-8 overflow-hidden rounded-full bg-secondary/30">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-ai shadow-glow-ai transition-all duration-500"
                style={{ width: `${(item.units / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 rounded-lg border border-primary/30 bg-primary/10 p-4">
        <div className="flex items-start gap-3">
          <Brain className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
          <div>
            <p className="mb-1 text-sm font-semibold text-foreground">AI Prediction</p>
            <p className="text-xs text-muted-foreground">{recommendation(forecast)}</p>
            {forecast.accuracy !== null && (
              <p className="mt-1 text-xs text-muted-foreground">Back-tested accuracy last week: {forecast.accuracy}%</p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
};

export default DemandForecast;
