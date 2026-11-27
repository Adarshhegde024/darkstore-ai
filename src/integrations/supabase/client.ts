import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

export function sanitizeSupabaseUrl(raw?: string): string {
  const fallback = "https://otqfnajmsemlbsilqtki.supabase.co";
  if (!raw || typeof raw !== "string") return fallback;
  let trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Auto-correct missing 'h' in 'ttps://' or 'ttp://'
  if (/^ttps?:\/\//i.test(trimmed)) {
    trimmed = "h" + trimmed;
  } else if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = "https://" + trimmed;
  }

  // Remove trailing slashes
  trimmed = trimmed.replace(/\/+$/, "");

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return trimmed;
    }
  } catch {
    // If not a parseable URL, fallback
  }

  return fallback;
}

export function sanitizeSupabaseKey(raw?: string): string {
  const fallback =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90cWZuYWptc2VtbGJzaWxxdGtpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAwNTE3NjgsImV4cCI6MjA3NTYyNzc2OH0.RzeMYLlXEmkykVB1IH6yKdjhACvtlqrr5whtsk_7jNc";
  if (!raw || typeof raw !== "string" || !raw.trim()) return fallback;
  return raw.trim();
}

export const SUPABASE_URL = sanitizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
export const SUPABASE_PUBLISHABLE_KEY = sanitizeSupabaseKey(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
);

function createSafeSupabaseClient() {
  const options = {
    auth: {
      storage: typeof window !== "undefined" ? localStorage : undefined,
      persistSession: true,
      autoRefreshToken: true,
    },
  };

  try {
    return createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, options);
  } catch (err) {
    console.warn("Error initializing primary Supabase client, falling back to default:", err);
    return createClient<Database>(
      "https://otqfnajmsemlbsilqtki.supabase.co",
      sanitizeSupabaseKey(),
      options
    );
  }
}

export const supabase = createSafeSupabaseClient();
