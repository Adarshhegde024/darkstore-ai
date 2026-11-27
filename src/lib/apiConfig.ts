const DEFAULT_RENDER_BACKEND = "https://darkstore-ai-backend.onrender.com";

export function getBackendUrl(): string {
  if (typeof window !== "undefined") {
    const custom = localStorage.getItem("darkstore_backend_url");
    if (custom) return custom.replace(/\/+$/, "");
  }
  const envUrl = import.meta.env.VITE_BACKEND_URL;
  if (envUrl) return envUrl.replace(/\/+$/, "");
  return DEFAULT_RENDER_BACKEND;
}

export function setBackendUrl(url: string) {
  if (typeof window !== "undefined") {
    if (url.trim()) {
      localStorage.setItem("darkstore_backend_url", url.trim().replace(/\/+$/, ""));
    } else {
      localStorage.removeItem("darkstore_backend_url");
    }
  }
}

export async function pingBackend(url = getBackendUrl()): Promise<{ ok: boolean; status?: string; latencyMs?: number }> {
  const start = performance.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch(`${url}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Math.round(performance.now() - start);
    if (resp.ok) {
      const data = await resp.json().catch(() => ({}));
      return { ok: true, status: data.status || "healthy", latencyMs };
    }
    return { ok: false, latencyMs };
  } catch {
    return { ok: false };
  }
}
