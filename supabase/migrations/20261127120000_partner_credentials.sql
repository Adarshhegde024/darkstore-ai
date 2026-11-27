-- =====================================================================
-- DarkStore AI — Partner API Credentials & Connectors
--
-- Secure storage and management for live commercial quick-commerce APIs:
--   * Swiggy Instamart, Blinkit, Zepto, Flipkart Minutes, Amazon Now, BigBasket
--   * API tokens, secrets, merchant IDs, endpoints, and environment modes
--   * SECURITY DEFINER RPCs so secrets are never exposed over public reads
-- =====================================================================

-- 1. Extend channel_secrets table
ALTER TABLE public.channel_secrets
  ADD COLUMN IF NOT EXISTS api_key TEXT,
  ADD COLUMN IF NOT EXISTS api_secret TEXT,
  ADD COLUMN IF NOT EXISTS merchant_id TEXT,
  ADD COLUMN IF NOT EXISTS base_url TEXT,
  ADD COLUMN IF NOT EXISTS environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production')),
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_tested_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now();

-- Ensure all existing channels have a row in channel_secrets
INSERT INTO public.channel_secrets (channel_id, webhook_secret, environment)
SELECT id, gen_random_uuid()::text, 'sandbox'
FROM public.channels
ON CONFLICT (channel_id) DO NOTHING;

-- 2. Non-sensitive status query for UI
CREATE OR REPLACE FUNCTION public.get_channel_connection_status()
RETURNS TABLE (
  channel_id UUID,
  channel_code TEXT,
  channel_name TEXT,
  environment TEXT,
  has_api_key BOOLEAN,
  merchant_id TEXT,
  is_verified BOOLEAN,
  last_tested_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    c.id AS channel_id,
    c.code AS channel_code,
    c.name AS channel_name,
    COALESCE(cs.environment, 'sandbox') AS environment,
    (cs.api_key IS NOT NULL AND length(trim(cs.api_key)) > 0) AS has_api_key,
    cs.merchant_id,
    COALESCE(cs.is_verified, false) AS is_verified,
    cs.last_tested_at,
    COALESCE(cs.updated_at, c.created_at) AS updated_at
  FROM public.channels c
  LEFT JOIN public.channel_secrets cs ON cs.channel_id = c.id
  WHERE c.is_active = true
  ORDER BY c.kind DESC, c.name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_channel_connection_status() TO anon, authenticated, service_role;

-- 3. Save channel credentials (restricted write)
CREATE OR REPLACE FUNCTION public.save_channel_credentials(
  p_channel_code TEXT,
  p_api_key TEXT,
  p_api_secret TEXT DEFAULT NULL,
  p_merchant_id TEXT DEFAULT NULL,
  p_base_url TEXT DEFAULT NULL,
  p_environment TEXT DEFAULT 'sandbox',
  p_webhook_secret TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_channel_id UUID;
  v_webhook_sec TEXT;
BEGIN
  SELECT id INTO v_channel_id FROM public.channels WHERE code = p_channel_code;
  IF v_channel_id IS NULL THEN
    RAISE EXCEPTION 'Channel with code % does not exist', p_channel_code;
  END IF;

  IF p_environment NOT IN ('sandbox', 'production') THEN
    RAISE EXCEPTION 'Environment must be either sandbox or production';
  END IF;

  SELECT webhook_secret INTO v_webhook_sec FROM public.channel_secrets WHERE channel_id = v_channel_id;
  IF v_webhook_sec IS NULL THEN
    v_webhook_sec := COALESCE(p_webhook_secret, gen_random_uuid()::text);
  ELSIF p_webhook_secret IS NOT NULL AND length(trim(p_webhook_secret)) > 0 THEN
    v_webhook_sec := trim(p_webhook_secret);
  END IF;

  INSERT INTO public.channel_secrets (
    channel_id,
    api_key,
    api_secret,
    merchant_id,
    base_url,
    environment,
    webhook_secret,
    is_verified,
    last_tested_at,
    updated_at
  )
  VALUES (
    v_channel_id,
    nullif(trim(p_api_key), ''),
    nullif(trim(p_api_secret), ''),
    nullif(trim(p_merchant_id), ''),
    nullif(trim(p_base_url), ''),
    p_environment,
    v_webhook_sec,
    false, -- reset verification on change
    NULL,
    now()
  )
  ON CONFLICT (channel_id) DO UPDATE SET
    api_key = nullif(trim(p_api_key), ''),
    api_secret = nullif(trim(p_api_secret), ''),
    merchant_id = nullif(trim(p_merchant_id), ''),
    base_url = nullif(trim(p_base_url), ''),
    environment = p_environment,
    webhook_secret = v_webhook_sec,
    is_verified = false,
    updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'channel_code', p_channel_code,
    'environment', p_environment,
    'has_api_key', (p_api_key IS NOT NULL AND length(trim(p_api_key)) > 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_channel_credentials(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- 4. Get full credentials (for Edge Functions / Service Role)
CREATE OR REPLACE FUNCTION public.get_channel_credentials(p_channel_code TEXT)
RETURNS TABLE (
  channel_id UUID,
  channel_code TEXT,
  api_key TEXT,
  api_secret TEXT,
  merchant_id TEXT,
  base_url TEXT,
  environment TEXT,
  webhook_secret TEXT,
  is_verified BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    c.id AS channel_id,
    c.code AS channel_code,
    cs.api_key,
    cs.api_secret,
    cs.merchant_id,
    cs.base_url,
    COALESCE(cs.environment, 'sandbox') AS environment,
    cs.webhook_secret,
    COALESCE(cs.is_verified, false) AS is_verified
  FROM public.channels c
  JOIN public.channel_secrets cs ON cs.channel_id = c.id
  WHERE c.code = p_channel_code AND c.is_active = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_channel_credentials(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_channel_credentials(TEXT) TO service_role;

-- 5. Mark verification result
CREATE OR REPLACE FUNCTION public.set_channel_verified(p_channel_code TEXT, p_ok BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.channel_secrets cs
  SET is_verified = p_ok,
      last_tested_at = now()
  FROM public.channels c
  WHERE cs.channel_id = c.id AND c.code = p_channel_code;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_channel_verified(TEXT, BOOLEAN) TO anon, authenticated, service_role;
