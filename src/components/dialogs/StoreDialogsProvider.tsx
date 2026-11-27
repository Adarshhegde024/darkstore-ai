import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { ProductInsight } from "@/lib/forecast";
import type { Alert, Order, Product } from "@/hooks/useStoreData";
import { RestockDialog } from "./RestockDialog";
import { AdjustStockDialog } from "./AdjustStockDialog";
import { ProductDetailsDialog } from "./ProductDetailsDialog";
import { GenerateOrderDialog } from "./GenerateOrderDialog";
import { AllAlertsDialog } from "./AllAlertsDialog";
import { ProductFormDialog } from "./ProductFormDialog";
import { TransferDialog } from "./TransferDialog";

type DialogState =
  | { kind: "none" }
  | { kind: "restock" | "adjust" | "details" | "transfer"; productId: string }
  | { kind: "generate-order"; productIds?: string[] }
  | { kind: "all-alerts" }
  | { kind: "product-form"; productId?: string };

interface StoreDialogs {
  openRestock: (productId: string) => void;
  openAdjust: (productId: string) => void;
  openDetails: (productId: string) => void;
  openTransfer: (productId: string) => void;
  openGenerateOrder: (productIds?: string[]) => void;
  openAllAlerts: () => void;
  openProductForm: (productId?: string) => void;
  handleAlertAction: (alert: Alert) => void;
}

const Ctx = createContext<StoreDialogs | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useStoreDialogs(): StoreDialogs {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useStoreDialogs must be used inside <StoreDialogsProvider>");
  return ctx;
}

interface Props {
  storeId: string;
  products: Product[];
  insights: Map<string, ProductInsight>;
  alerts: Alert[];
  orders: Order[];
  children: ReactNode;
}

export function StoreDialogsProvider({ storeId, products, insights, alerts, orders, children }: Props) {
  const [state, setState] = useState<DialogState>({ kind: "none" });
  const close = () => setState({ kind: "none" });

  const api = useMemo<StoreDialogs>(() => {
    const openRestock = (productId: string) => setState({ kind: "restock", productId });
    const openAdjust = (productId: string) => setState({ kind: "adjust", productId });
    const openDetails = (productId: string) => setState({ kind: "details", productId });
    const openGenerateOrder = (productIds?: string[]) => setState({ kind: "generate-order", productIds });
    return {
      openRestock,
      openAdjust,
      openDetails,
      openGenerateOrder,
      openTransfer: (productId: string) => setState({ kind: "transfer", productId }),
      openAllAlerts: () => setState({ kind: "all-alerts" }),
      openProductForm: (productId?: string) => setState({ kind: "product-form", productId }),
      handleAlertAction: (alert: Alert) => {
        const pid = alert.product_id ?? undefined;
        switch (alert.action_type) {
          case "restock":
            if (pid) openRestock(pid);
            break;
          case "adjust_stock":
            if (pid) openAdjust(pid);
            break;
          case "view_details":
            if (pid) openDetails(pid);
            break;
          case "generate_order":
          default:
            openGenerateOrder(pid ? [pid] : undefined);
        }
      },
    };
  }, []);

  const productId = "productId" in state ? state.productId : undefined;
  const product = productId ? products.find((p) => p.id === productId) : undefined;
  const insight = productId ? insights.get(productId) : undefined;
  const onOpenChange = (open: boolean) => !open && close();

  return (
    <Ctx.Provider value={api}>
      {children}
      <RestockDialog open={state.kind === "restock"} onOpenChange={onOpenChange} product={product} insight={insight} />
      <AdjustStockDialog open={state.kind === "adjust"} onOpenChange={onOpenChange} product={product} />
      <ProductDetailsDialog
        open={state.kind === "details"}
        onOpenChange={onOpenChange}
        product={product}
        insight={insight}
        onRestock={() => product && api.openRestock(product.id)}
        onAdjust={() => product && api.openAdjust(product.id)}
        onEdit={() => product && api.openProductForm(product.id)}
        onTransfer={() => product && api.openTransfer(product.id)}
      />
      <TransferDialog open={state.kind === "transfer"} onOpenChange={onOpenChange} product={product} insight={insight} />
      <GenerateOrderDialog
        open={state.kind === "generate-order"}
        onOpenChange={onOpenChange}
        products={products}
        insights={insights}
        orders={orders}
        preselect={state.kind === "generate-order" ? state.productIds : undefined}
      />
      <AllAlertsDialog
        open={state.kind === "all-alerts"}
        onOpenChange={onOpenChange}
        alerts={alerts}
        onAction={api.handleAlertAction}
      />
      <ProductFormDialog
        open={state.kind === "product-form"}
        onOpenChange={onOpenChange}
        product={state.kind === "product-form" ? product : undefined}
        storeId={storeId}
        categories={[...new Set(products.map((p) => p.category))].sort()}
      />
    </Ctx.Provider>
  );
}
