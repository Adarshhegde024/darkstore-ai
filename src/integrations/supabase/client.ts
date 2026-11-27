import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ||
  "https://otqfnajmsemlbsilqtki.supabase.co";

const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90cWZuYWptc2VtbGJzaWxxdGtpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAwNTE3NjgsImV4cCI6MjA3NTYyNzc2OH0.RzeMYLlXEmkykVB1IH6yKdjhACvtlqrr5whtsk_7jNc";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: typeof window !== "undefined" ? localStorage : undefined,
    persistSession: true,
    autoRefreshToken: true,
  },
});
