/**
 * channel-gateway — the bridge between DarkStore AI and delivery channels.
 *
 *   POST /channel-gateway/webhook/{channel_code}   orders from a channel (HMAC-signed)
 *   POST /channel-gateway/sync      {store_id}      push pending stock levels to channels
 *   POST /channel-gateway/simulate  {store_id}      generate live demo orders (SIMULATOR_ENABLED)
 *
 * Deploy with verify_jwt = false (channels can't send Supabase JWTs); the
 * webhook route checks HMAC signatures and the app routes check the API key.
 */
import { createClient } from "npm:@supabase/supabase-js@2.75.0";
import { createHandler } from "./handler.ts";
import { supabaseRepo } from "./repo.ts";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

const db = createClient(url, serviceKey, { auth: { persistSession: false } });

Deno.serve(createHandler(supabaseRepo(db), Deno.env));
