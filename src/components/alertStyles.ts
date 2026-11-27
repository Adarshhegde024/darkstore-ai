import { AlertTriangle, Clock, Package, TrendingUp, type LucideIcon } from "lucide-react";

export const ALERT_SEVERITY: Record<string, number> = { critical: 0, warning: 1, low: 2, insight: 3 };

export const alertStyle = (type: string) =>
  ({
    critical: "border-destructive/50 bg-destructive/5",
    warning: "border-warning/50 bg-warning/5",
    low: "border-warning/30 bg-warning/5",
    insight: "border-primary/30 bg-primary/5",
  })[type] ?? "";

export const alertIconClasses = (type: string) =>
  ({
    critical: "bg-destructive/20 text-destructive",
    warning: "bg-warning/20 text-warning",
    low: "bg-warning/20 text-warning",
    insight: "bg-primary/20 text-primary",
  })[type] ?? "bg-muted text-foreground";

export const alertIcon = (type: string): LucideIcon =>
  ({ critical: AlertTriangle, warning: Clock, low: Package, insight: TrendingUp })[type] ?? AlertTriangle;

export const actionLabel = (actionType: string) =>
  ({
    restock: "Restock Now",
    view_details: "View Details",
    generate_order: "Generate Order",
    adjust_stock: "Adjust Stock",
  })[actionType] ?? "Take Action";
