import { supabase } from "@/integrations/supabase/client";

export type ConnectionMode = "local" | "cloud";

export interface ConnectionStatus {
  mode: ConnectionMode;
  isChecking: boolean;
  cloudUrl: string | null;
  lastChecked: number | null;
  error: string | null;
}

type StatusListener = (status: ConnectionStatus) => void;

const STORAGE_CUSTOM_URL = "darkstore_custom_supabase_url";
const STORAGE_CUSTOM_KEY = "darkstore_custom_supabase_key";
const STORAGE_FORCED_MODE = "darkstore_forced_mode";

class ConnectionManager {
  private mode: ConnectionMode = "local";
  private isChecking = false;
  private lastChecked: number | null = null;
  private lastError: string | null = null;
  private listeners = new Set<StatusListener>();

  constructor() {
    const forced = typeof window !== "undefined" ? localStorage.getItem(STORAGE_FORCED_MODE) : null;
    if (forced === "local") {
      this.mode = "local";
    } else {
      // Auto-probe on startup
      if (typeof window !== "undefined") {
        setTimeout(() => this.checkHealth(), 100);
      }
    }
  }

  public getStatus(): ConnectionStatus {
    const url =
      (typeof window !== "undefined" && localStorage.getItem(STORAGE_CUSTOM_URL)) ||
      import.meta.env.VITE_SUPABASE_URL ||
      "https://otqfnajmsemlbsilqtki.supabase.co";

    return {
      mode: this.mode,
      isChecking: this.isChecking,
      cloudUrl: url,
      lastChecked: this.lastChecked,
      error: this.lastError,
    };
  }

  public subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const status = this.getStatus();
    this.listeners.forEach((l) => l(status));
  }

  public isCloudMode(): boolean {
    return this.mode === "cloud";
  }

  public async checkHealth(): Promise<boolean> {
    this.isChecking = true;
    this.notify();

    try {
      // Race supabase query with a 2.5 second timeout
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);

      const probe = supabase
        .from("stores")
        .select("id")
        .limit(1);

      const res = await Promise.race([
        probe,
        new Promise<{ data: null; error: Error }>((_, reject) => {
          controller.signal.addEventListener("abort", () =>
            reject(new Error("Connection probe timed out")),
          );
        }),
      ]);

      clearTimeout(timeout);

      if (res && !("error" in res && res.error && (res.error as { message?: string }).message?.includes("fetch"))) {
        this.mode = "cloud";
        this.lastError = null;
      } else {
        this.mode = "local";
        this.lastError = "Remote database unreachable; using Real-Time Local Engine.";
      }
    } catch (err) {
      this.mode = "local";
      this.lastError = err instanceof Error ? err.message : "Failed to reach Supabase";
    } finally {
      this.isChecking = false;
      this.lastChecked = Date.now();
      this.notify();
    }

    return this.mode === "cloud";
  }

  public setMode(mode: ConnectionMode) {
    this.mode = mode;
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_FORCED_MODE, mode);
    }
    this.notify();
  }

  public configureCustomSupabase(url: string, anonKey: string) {
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_CUSTOM_URL, url.trim());
      localStorage.setItem(STORAGE_CUSTOM_KEY, anonKey.trim());
      localStorage.removeItem(STORAGE_FORCED_MODE);
    }
    this.checkHealth();
  }

  public clearCustomSupabase() {
    if (typeof window !== "undefined") {
      localStorage.removeItem(STORAGE_CUSTOM_URL);
      localStorage.removeItem(STORAGE_CUSTOM_KEY);
      localStorage.removeItem(STORAGE_FORCED_MODE);
    }
    this.checkHealth();
  }
}

export const connectionManager = new ConnectionManager();
