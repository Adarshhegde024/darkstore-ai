import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import type { Alert } from "@/hooks/useStoreData";
import { useStoreDialogs } from "./dialogs/StoreDialogsProvider";
import { ALERT_SEVERITY, actionLabel, alertIcon, alertIconClasses, alertStyle } from "./alertStyles";

const QuickActions = ({ alerts }: { alerts: Alert[] }) => {
  const { handleAlertAction, openAllAlerts } = useStoreDialogs();

  const active = alerts
    .filter((a) => !a.is_resolved)
    .sort(
      (a, b) =>
        (ALERT_SEVERITY[a.type] ?? 9) - (ALERT_SEVERITY[b.type] ?? 9) ||
        new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime(),
    );
  const top = active.slice(0, 4);

  return (
    <Card className="border-border bg-card p-6">
      <div className="mb-4">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <AlertTriangle className="h-5 w-5 text-warning" />
          Quick Actions
        </h3>
        <p className="text-sm text-muted-foreground">
          {active.length ? `${active.length} alert${active.length === 1 ? "" : "s"} need attention` : "Alerts requiring attention"}
        </p>
      </div>

      <div className="space-y-3">
        {top.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-muted-foreground">
            <CheckCircle2 className="h-8 w-8 text-success" />
            <p>No active alerts. All clear.</p>
          </div>
        ) : (
          top.map((alert) => {
            const Icon = alertIcon(alert.type);
            return (
              <div key={alert.id} className={`rounded-lg border p-4 transition-all hover:shadow-lg ${alertStyle(alert.type)}`}>
                <div className="flex items-start gap-3">
                  <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${alertIconClasses(alert.type)}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-start justify-between">
                      <h4 className="text-sm font-semibold text-foreground">{alert.title}</h4>
                      <span className="ml-2 whitespace-nowrap text-xs text-muted-foreground">
                        {alert.created_at && formatDistanceToNow(new Date(alert.created_at), { addSuffix: true })}
                      </span>
                    </div>
                    <p className="mb-3 text-xs text-muted-foreground">{alert.message}</p>
                    <Button
                      size="sm"
                      variant={alert.type === "critical" ? "destructive" : "secondary"}
                      className="w-full"
                      onClick={() => handleAlertAction(alert)}
                    >
                      {actionLabel(alert.action_type)}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="mt-4 border-t border-border pt-4">
        <Button variant="outline" className="w-full" onClick={openAllAlerts}>
          View All Alerts{active.length > top.length ? ` (${active.length})` : ""}
        </Button>
      </div>
    </Card>
  );
};

export default QuickActions;
