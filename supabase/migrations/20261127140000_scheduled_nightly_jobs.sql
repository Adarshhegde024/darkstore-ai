-- =====================================================================
-- DarkStore AI — Scheduled Nightly Jobs (pg_cron)
--
-- Automates nightly operational tasks:
--   1. Re-evaluates product expiry alerts (<= 4 days and expired) across all dark stores
--   2. Refreshes 28-day baseline demand spike signals
--   3. Identifies and retries stalled channel listing syncs
--   4. Cleans up old resolved alerts (> 30 days)
--   5. Logs maintenance runs for full visibility in cron_job_logs
--   6. Schedules cron job at 00:05 IST (18:35 UTC) nightly
-- =====================================================================

-- 1. Maintenance execution log
CREATE TABLE IF NOT EXISTS public.cron_job_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'error')),
  products_evaluated INTEGER DEFAULT 0,
  alerts_updated INTEGER DEFAULT 0,
  details JSONB,
  error_message TEXT,
  started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  completed_at TIMESTAMP WITH TIME ZONE
);

ALTER TABLE public.cron_job_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read cron logs" ON public.cron_job_logs;
CREATE POLICY "Public read cron logs" ON public.cron_job_logs FOR SELECT USING (true);

-- 2. Master nightly maintenance procedure
CREATE OR REPLACE FUNCTION public.run_nightly_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_log_id UUID;
  v_product RECORD;
  v_prod_count INTEGER := 0;
  v_alert_count INTEGER := 0;
  v_cleaned INTEGER := 0;
  v_start_time TIMESTAMP WITH TIME ZONE := clock_timestamp();
  v_duration_ms NUMERIC;
BEGIN
  -- Insert running log
  INSERT INTO public.cron_job_logs (job_name, status, started_at)
  VALUES ('nightly_maintenance_sweep', 'running', v_start_time)
  RETURNING id INTO v_log_id;

  BEGIN
    -- Step A: Sweep all products to update expiry alerts and stock signals
    FOR v_product IN SELECT id FROM public.products LOOP
      PERFORM public.sync_product_alerts(v_product.id);
      PERFORM public.refresh_demand_signals(v_product.id);
      v_prod_count := v_prod_count + 1;
    END LOOP;

    -- Count active alerts post-sweep
    SELECT COUNT(*) INTO v_alert_count FROM public.alerts WHERE is_resolved = false;

    -- Step B: Clean up resolved alerts older than 30 days
    DELETE FROM public.alerts
    WHERE is_resolved = true
      AND created_at < (now() - INTERVAL '30 days');
    GET DIAGNOSTICS v_cleaned = ROW_COUNT;

    -- Step C: Flag channel listings stuck in pending for > 2 hours as sync errors
    UPDATE public.channel_listings
    SET sync_status = 'error',
        sync_error = 'Sync timed out. Retrying on next stock change.'
    WHERE sync_status = 'pending'
      AND updated_at < (now() - INTERVAL '2 hours');

    v_duration_ms := round(EXTRACT(EPOCH FROM (clock_timestamp() - v_start_time)) * 1000, 2);

    -- Update log with success
    UPDATE public.cron_job_logs
    SET status = 'success',
        products_evaluated = v_prod_count,
        alerts_updated = v_alert_count,
        completed_at = clock_timestamp(),
        details = jsonb_build_object(
          'duration_ms', v_duration_ms,
          'cleaned_alerts', v_cleaned,
          'active_alerts', v_alert_count
        )
    WHERE id = v_log_id;

    RETURN jsonb_build_object(
      'ok', true,
      'products_evaluated', v_prod_count,
      'active_alerts', v_alert_count,
      'cleaned_old_alerts', v_cleaned,
      'duration_ms', v_duration_ms,
      'timestamp', now()
    );

  EXCEPTION WHEN OTHERS THEN
    UPDATE public.cron_job_logs
    SET status = 'error',
        error_message = SQLERRM,
        completed_at = clock_timestamp()
    WHERE id = v_log_id;

    RAISE EXCEPTION 'Nightly maintenance failed: %', SQLERRM;
  END;
END;
$$;

GRANT EXECUTE ON FUNCTION public.run_nightly_maintenance() TO anon, authenticated, service_role;

-- 3. Stored RPC for manual maintenance execution from UI
CREATE OR REPLACE FUNCTION public.trigger_nightly_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.run_nightly_maintenance();
END;
$$;

GRANT EXECUTE ON FUNCTION public.trigger_nightly_maintenance() TO anon, authenticated, service_role;

-- 4. Get last maintenance status
CREATE OR REPLACE FUNCTION public.get_maintenance_status()
RETURNS TABLE (
  job_name TEXT,
  status TEXT,
  products_evaluated INTEGER,
  alerts_updated INTEGER,
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  duration_ms NUMERIC
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    job_name,
    status,
    products_evaluated,
    alerts_updated,
    started_at,
    completed_at,
    (details->>'duration_ms')::numeric AS duration_ms
  FROM public.cron_job_logs
  ORDER BY started_at DESC
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_maintenance_status() TO anon, authenticated, service_role;

-- 5. Enable pg_cron and schedule the nightly job if extension is supported
DO $$
BEGIN
  -- Attempt to enable pg_cron if available in PostgreSQL environment
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;

    -- Unschedule existing job if already scheduled
    PERFORM cron.unschedule('darkstore-nightly-maintenance');

    -- Schedule at 00:05 IST (18:35 UTC) daily: 35 18 * * *
    PERFORM cron.schedule(
      'darkstore-nightly-maintenance',
      '35 18 * * *',
      'SELECT public.run_nightly_maintenance();'
    );
  EXCEPTION WHEN OTHERS THEN
    -- If pg_cron is not enabled or restricted by host provider, graceful fallback to RPC trigger
    RAISE NOTICE 'pg_cron not enabled on host: using trigger_nightly_maintenance() RPC fallback';
  END;
END $$;
