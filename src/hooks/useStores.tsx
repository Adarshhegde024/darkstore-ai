import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { localDataEngine, type Store } from "@/lib/localDataEngine";
import { connectionManager } from "@/lib/connectionManager";

export type { Store };

const STORAGE_KEY = "darkstore.store";

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function save(code: string) {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* storage unavailable */
  }
}

interface StoreContextValue {
  stores: Store[];
  store: Store | null;
  storeId: string | null;
  setStoreId: (id: string) => void;
  /** Select by code; works for a store created moments ago. */
  selectStoreCode: (code: string) => void;
  isLoading: boolean;
  error: unknown;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export const storesQueryKey = ["stores"] as const;

export function useStoresQuery() {
  return useQuery({
    queryKey: storesQueryKey,
    queryFn: async () => {
      if (!connectionManager.isCloudMode()) {
        return localDataEngine.getStores();
      }
      try {
        const { data, error } = await supabase.from("stores").select("*").order("code");
        if (error) throw error;
        if (data && data.length > 0) return data;
        return localDataEngine.getStores();
      } catch (err) {
        // Fallback gracefully to local store engine
        return localDataEngine.getStores();
      }
    },
    staleTime: 30_000,
  });
}

/**
 * Tracks the selected store. The selection lives in the URL (?store=DS-02)
 * so links are shareable, and is remembered in localStorage between visits.
 */
export function StoreProvider({ children }: { children: ReactNode }) {
  const { data: stores = [], isLoading, error } = useStoresQuery();
  const [params, setParams] = useSearchParams();
  const code = params.get("store") ?? readSaved();

  const store = useMemo(
    () => stores.find((s) => s.code === code) ?? stores[0] ?? null,
    [stores, code],
  );

  useEffect(() => {
    if (store) save(store.code);
  }, [store]);

  const selectStoreCode = useCallback(
    (nextCode: string) => {
      save(nextCode);
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set("store", nextCode);
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setStoreId = useCallback(
    (id: string) => {
      const next = stores.find((s) => s.id === id);
      if (next) selectStoreCode(next.code);
    },
    [stores, selectStoreCode],
  );

  const value = useMemo(
    () => ({ stores, store, storeId: store?.id ?? null, setStoreId, selectStoreCode, isLoading, error: null }),
    [stores, store, setStoreId, selectStoreCode, isLoading],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCurrentStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useCurrentStore must be used inside <StoreProvider>");
  return ctx;
}
