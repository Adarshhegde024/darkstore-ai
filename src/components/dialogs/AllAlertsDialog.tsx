import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useStoreActions, type Alert } from "@/hooks/useStoreData";
import { AlertTriangle, CheckCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { actionLabel, alertIcon, alertIconClasses, alertStyle } from "../alertStyles";

interface AllAlertsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  alerts: Alert[];
  onAction: (alert: Alert) => void;
}

export const AllAlertsDialog = ({ open, onOpenChange, alerts, onAction }: AllAlertsDialogProps) => {
  const [filter, setFilter] = useState<"all" | "active">("active");
  const [busy, setBusy] = useState<string | null>(null);
  const { toast } = useToast();
  const { resolveAlert } = useStoreActions();

  const shown = filter === "active" ? alerts.filter((a) => !a.is_resolved) : alerts;

  const resolve = async (id: string) => {
    setBusy(id);
    try {
      await resolveAlert(id);
    } catch (e) {
      toast({ title: "Couldn't resolve alert", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] max-w-2xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between pr-6">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              All Alerts
            </span>
            <div className="flex gap-2">
              <Button variant={filter === "active" ? "default" : "outline"} size="sm" onClick={() => setFilter("active")}>
                Active
              </Button>
              <Button variant={filter === "all" ? "default" : "outline"} size="sm" onClick={() => setFilter("all")}>
                All
              </Button>
            </div>
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 space-y-3 overflow-y-auto py-2">
          {shown.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {filter === "active" ? "No active alerts. All clear." : "No alerts found"}
            </p>
          ) : (
            shown.map((alert) => {
              const Icon = alertIcon(alert.type);
              return (
                <div
                  key={alert.id}
                  className={`rounded-lg border p-4 transition-all ${alertStyle(alert.type)} ${alert.is_resolved ? "opacity-60" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${alertIconClasses(alert.type)}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-semibold">{alert.title}</h4>
                          {alert.is_resolved && (
                            <Badge className="bg-success/20 text-success">
                              <CheckCircle className="mr-1 h-3 w-3" />
                              Resolved
                            </Badge>
                          )}
                        </div>
                        <span className="ml-2 whitespace-nowrap text-xs text-muted-foreground">
                          {alert.created_at && formatDistanceToNow(new Date(alert.created_at), { addSuffix: true })}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">{alert.message}</p>
                      {!alert.is_resolved && (
                        <div className="mt-3 flex gap-2">
                          <Button size="sm" variant="secondary" onClick={() => onAction(alert)}>
                            {actionLabel(alert.action_type)}
                          </Button>
                          <Button size="sm" variant="ghost" disabled={busy === alert.id} onClick={() => resolve(alert.id)}>
                            Dismiss
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
