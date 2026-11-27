-- =====================================================================
-- DarkStore AI — core operations
--   * sales history (+ 28 days of seeded demo data) to drive forecasting
--   * daily_product_sales view (store-local days, Asia/Kolkata)
--   * data integrity constraints
--   * atomic, validated RPCs for every write (no more client-side stock math)
--   * automatic alert generation / resolution from stock, expiry and demand
--   * realtime publication so the dashboard actually updates live
--   * locked-down RLS: public can read, writes only through the RPCs
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Sales history
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price DECIMAL(10,2) NOT NULL CHECK (unit_price >= 0),
  sold_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sales_product_sold_at_idx ON public.sales (product_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS sales_sold_at_idx ON public.sales (sold_at DESC);
CREATE INDEX IF NOT EXISTS alerts_product_unresolved_idx ON public.alerts (product_id, type) WHERE is_resolved = false;
CREATE INDEX IF NOT EXISTS orders_product_status_idx ON public.orders (product_id, status);

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read access for sales" ON public.sales;
CREATE POLICY "Public read access for sales" ON public.sales FOR SELECT USING (true);

ALTER TABLE public.sales REPLICA IDENTITY FULL;

-- Daily units per product, bucketed by the store's local day.
CREATE OR REPLACE VIEW public.daily_product_sales
WITH (security_invoker = true) AS
SELECT
  s.product_id,
  (s.sold_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
  SUM(s.quantity)::integer AS units,
  SUM(s.quantity * s.unit_price)::numeric(12,2) AS revenue
FROM public.sales s
GROUP BY s.product_id, (s.sold_at AT TIME ZONE 'Asia/Kolkata')::date;

-- ---------------------------------------------------------------------
-- 2. Integrity constraints
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_stock_non_negative') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_stock_non_negative CHECK (stock >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_threshold_non_negative') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_threshold_non_negative CHECK (reorder_threshold >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_price_non_negative') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_price_non_negative CHECK (price >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_quantity_positive') THEN
    -- NOT VALID: older adjustment rows may contain 0; enforce for new rows only.
    ALTER TABLE public.orders ADD CONSTRAINT orders_quantity_positive CHECK (quantity > 0) NOT VALID;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3. Alert engine
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_product_alerts(p_product_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p public.products%ROWTYPE;
  v_has_pending BOOLEAN;
  v_days_to_expiry INTEGER;
BEGIN
  SELECT * INTO p FROM public.products WHERE id = p_product_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.orders
    WHERE product_id = p.id AND status IN ('pending', 'processing')
  ) INTO v_has_pending;

  -- Critical: 5 units or fewer
  IF p.stock <= 5 THEN
    UPDATE public.alerts
       SET message = p.name || ' down to ' || p.stock || ' units'
     WHERE product_id = p.id AND type = 'critical' AND is_resolved = false;
    IF NOT FOUND THEN
      INSERT INTO public.alerts (type, title, message, product_id, action_type)
      VALUES ('critical', 'Critical Stock Alert', p.name || ' down to ' || p.stock || ' units', p.id, 'restock');
    END IF;
  ELSE
    UPDATE public.alerts SET is_resolved = true
     WHERE product_id = p.id AND type = 'critical' AND is_resolved = false;
  END IF;

  -- Low: below reorder threshold (but not critical) and nothing already on order
  IF p.stock > 5 AND p.stock < p.reorder_threshold AND NOT v_has_pending THEN
    UPDATE public.alerts
       SET message = p.name || ' at ' || p.stock || ' units (threshold ' || p.reorder_threshold || ')'
     WHERE product_id = p.id AND type = 'low' AND is_resolved = false;
    IF NOT FOUND THEN
      INSERT INTO public.alerts (type, title, message, product_id, action_type)
      VALUES ('low', 'Low Stock', p.name || ' at ' || p.stock || ' units (threshold ' || p.reorder_threshold || ')', p.id, 'generate_order');
    END IF;
  ELSE
    UPDATE public.alerts SET is_resolved = true
     WHERE product_id = p.id AND type = 'low' AND is_resolved = false;
  END IF;

  -- Expiry: stock on hand that expires within 4 days
  IF p.expiry_date IS NOT NULL AND p.stock > 0 AND p.expiry_date < now() + interval '4 days' THEN
    v_days_to_expiry := CEIL(EXTRACT(EPOCH FROM (p.expiry_date - now())) / 86400)::integer;
    UPDATE public.alerts
       SET message = p.stock || ' units of ' || p.name || CASE WHEN p.expiry_date < now() THEN ' have expired — remove from shelf' WHEN v_days_to_expiry <= 1 THEN ' expire within a day' ELSE ' expire in ' || v_days_to_expiry || ' days' END
     WHERE product_id = p.id AND type = 'warning' AND is_resolved = false;
    IF NOT FOUND THEN
      INSERT INTO public.alerts (type, title, message, product_id, action_type)
      VALUES ('warning', 'Expiry Warning',
              p.stock || ' units of ' || p.name || CASE WHEN p.expiry_date < now() THEN ' have expired — remove from shelf' WHEN v_days_to_expiry <= 1 THEN ' expire within a day' ELSE ' expire in ' || v_days_to_expiry || ' days' END,
              p.id, 'view_details');
    END IF;
  ELSE
    UPDATE public.alerts SET is_resolved = true
     WHERE product_id = p.id AND type = 'warning' AND is_resolved = false;
  END IF;
END;
$$;

-- Demand engine: classify demand level from the last 14 days and raise an
-- insight alert when the last 3 full days run >= 30% above the 11 days before.
CREATE OR REPLACE FUNCTION public.refresh_demand_signals(p_product_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_avg14 NUMERIC;
  v_recent3 NUMERIC;
  v_base NUMERIC;
  v_level TEXT;
  v_lift INTEGER;
  v_today DATE;
BEGIN
  SELECT name INTO v_name FROM public.products WHERE id = p_product_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- Whole store-local days only (today is partial and excluded).
  v_today := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  SELECT COALESCE(SUM(units) FILTER (WHERE day >= v_today - 14), 0) / 14.0,
         COALESCE(SUM(units) FILTER (WHERE day >= v_today - 3), 0) / 3.0,
         COALESCE(SUM(units) FILTER (WHERE day < v_today - 3), 0) / 11.0
    INTO v_avg14, v_recent3, v_base
    FROM public.daily_product_sales
   WHERE product_id = p_product_id AND day >= v_today - 14 AND day < v_today;

  v_level := CASE WHEN v_avg14 >= 12 THEN 'high' WHEN v_avg14 >= 6 THEN 'medium' ELSE 'low' END;
  UPDATE public.products SET demand_level = v_level
   WHERE id = p_product_id AND demand_level IS DISTINCT FROM v_level;

  IF v_base >= 3 AND v_recent3 >= v_base * 1.3 THEN
    v_lift := ROUND((v_recent3 / v_base - 1) * 100);
    UPDATE public.alerts
       SET message = v_name || ' trending +' || v_lift || '% vs its 2-week baseline'
     WHERE product_id = p_product_id AND type = 'insight' AND is_resolved = false;
    IF NOT FOUND THEN
      INSERT INTO public.alerts (type, title, message, product_id, action_type)
      VALUES ('insight', 'Demand Spike Detected', v_name || ' trending +' || v_lift || '% vs its 2-week baseline', p_product_id, 'adjust_stock');
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_products_sync_alerts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_product_alerts(NEW.id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_orders_sync_alerts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.product_id IS NOT NULL THEN
    PERFORM public.sync_product_alerts(NEW.product_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS products_sync_alerts ON public.products;
CREATE TRIGGER products_sync_alerts
  AFTER INSERT OR UPDATE OF stock, reorder_threshold, expiry_date, name ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_products_sync_alerts();

DROP TRIGGER IF EXISTS orders_sync_alerts ON public.orders;
CREATE TRIGGER orders_sync_alerts
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_orders_sync_alerts();

-- ---------------------------------------------------------------------
-- 4. Write RPCs (validated + atomic)
-- ---------------------------------------------------------------------

-- Restock (+) or manual adjustment (+/-). Returns the new stock level.
CREATE OR REPLACE FUNCTION public.adjust_product_stock(
  p_product_id UUID,
  p_delta INTEGER,
  p_order_type TEXT DEFAULT 'adjustment',
  p_notes TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_stock INTEGER;
  v_name TEXT;
BEGIN
  IF p_order_type NOT IN ('restock', 'adjustment') THEN
    RAISE EXCEPTION 'Invalid order type: %', p_order_type;
  END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Quantity must be a non-zero whole number';
  END IF;
  IF p_order_type = 'restock' AND p_delta < 0 THEN
    RAISE EXCEPTION 'Restock quantity must be positive';
  END IF;
  IF abs(p_delta) > 100000 THEN
    RAISE EXCEPTION 'Quantity too large';
  END IF;

  UPDATE public.products
     SET stock = stock + p_delta
   WHERE id = p_product_id AND stock + p_delta >= 0
  RETURNING stock, name INTO v_new_stock, v_name;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id) THEN
      RAISE EXCEPTION 'Not enough stock for this adjustment';
    END IF;
    RAISE EXCEPTION 'Product not found';
  END IF;

  INSERT INTO public.orders (product_id, quantity, order_type, status, notes)
  VALUES (
    p_product_id, abs(p_delta), p_order_type, 'completed',
    COALESCE(NULLIF(left(trim(p_notes), 500), ''),
             CASE WHEN p_order_type = 'restock' THEN 'Restocked ' || v_name
                  ELSE 'Stock adjusted for ' || v_name || ': ' || CASE WHEN p_delta > 0 THEN '+' ELSE '' END || p_delta END)
  );

  -- A manual adjustment is the response to a demand insight.
  IF p_order_type = 'adjustment' THEN
    UPDATE public.alerts SET is_resolved = true
     WHERE product_id = p_product_id AND type = 'insight' AND is_resolved = false;
  END IF;

  RETURN v_new_stock;
END;
$$;

-- Create pending purchase orders. p_items: [{"product_id": "...", "quantity": 25}, ...]
CREATE OR REPLACE FUNCTION public.create_purchase_orders(p_items JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_qty INTEGER;
  v_pid UUID;
  v_name TEXT;
  v_count INTEGER := 0;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No items supplied';
  END IF;
  IF jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'Too many items';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    IF v_qty IS NULL OR v_qty <= 0 OR v_qty > 100000 THEN
      RAISE EXCEPTION 'Invalid quantity for product %', v_pid;
    END IF;
    SELECT name INTO v_name FROM public.products WHERE id = v_pid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found: %', v_pid;
    END IF;
    INSERT INTO public.orders (product_id, quantity, order_type, status, notes)
    VALUES (v_pid, v_qty, 'generated', 'pending', 'AI-suggested purchase order for ' || v_name);
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- Receive a pending purchase order into stock. Returns the new stock level.
CREATE OR REPLACE FUNCTION public.receive_order(p_order_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.orders%ROWTYPE;
  v_new_stock INTEGER;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status NOT IN ('pending', 'processing') THEN
    RAISE EXCEPTION 'Order is already %', o.status;
  END IF;

  UPDATE public.products SET stock = stock + o.quantity
   WHERE id = o.product_id
  RETURNING stock INTO v_new_stock;

  UPDATE public.orders SET status = 'completed' WHERE id = o.id;
  RETURN v_new_stock;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_order(p_order_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.orders SET status = 'cancelled'
   WHERE id = p_order_id AND status IN ('pending', 'processing');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or no longer open';
  END IF;
END;
$$;

-- Record a customer sale (decrements stock). Returns the new stock level.
CREATE OR REPLACE FUNCTION public.record_sale(p_product_id UUID, p_quantity INTEGER DEFAULT 1)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_stock INTEGER;
  v_price NUMERIC;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 1000 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 1000';
  END IF;

  UPDATE public.products
     SET stock = stock - p_quantity
   WHERE id = p_product_id AND stock >= p_quantity
  RETURNING stock, price INTO v_new_stock, v_price;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id) THEN
      RAISE EXCEPTION 'Not enough stock to fulfil this sale';
    END IF;
    RAISE EXCEPTION 'Product not found';
  END IF;

  INSERT INTO public.sales (product_id, quantity, unit_price) VALUES (p_product_id, p_quantity, v_price);
  PERFORM public.refresh_demand_signals(p_product_id);
  RETURN v_new_stock;
END;
$$;

-- Create or update a product. Stock is only set on creation; afterwards it
-- changes exclusively through restock / adjustment / sales / received orders.
CREATE OR REPLACE FUNCTION public.upsert_product(
  p_name TEXT,
  p_category TEXT,
  p_price NUMERIC,
  p_reorder_threshold INTEGER,
  p_expiry_date TIMESTAMP WITH TIME ZONE DEFAULT NULL,
  p_initial_stock INTEGER DEFAULT 0,
  p_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_name IS NULL OR length(trim(p_name)) = 0 OR length(p_name) > 120 THEN
    RAISE EXCEPTION 'Name is required (max 120 characters)';
  END IF;
  IF p_category IS NULL OR length(trim(p_category)) = 0 OR length(p_category) > 60 THEN
    RAISE EXCEPTION 'Category is required (max 60 characters)';
  END IF;
  IF p_price IS NULL OR p_price < 0 OR p_price > 1000000 THEN
    RAISE EXCEPTION 'Invalid price';
  END IF;
  IF p_reorder_threshold IS NULL OR p_reorder_threshold < 0 OR p_reorder_threshold > 100000 THEN
    RAISE EXCEPTION 'Invalid reorder threshold';
  END IF;

  IF p_id IS NULL THEN
    IF p_initial_stock IS NULL OR p_initial_stock < 0 OR p_initial_stock > 100000 THEN
      RAISE EXCEPTION 'Invalid initial stock';
    END IF;
    INSERT INTO public.products (name, category, price, reorder_threshold, expiry_date, stock, demand_level)
    VALUES (trim(p_name), trim(p_category), p_price, p_reorder_threshold, p_expiry_date, p_initial_stock, 'low')
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.products
       SET name = trim(p_name), category = trim(p_category), price = p_price,
           reorder_threshold = p_reorder_threshold, expiry_date = p_expiry_date
     WHERE id = p_id
    RETURNING id INTO v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  END IF;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_alert(p_alert_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.alerts SET is_resolved = true WHERE id = p_alert_id;
END;
$$;

-- Internal helpers are not callable from the API; the RPCs above are.
REVOKE ALL ON FUNCTION public.sync_product_alerts(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refresh_demand_signals(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_products_sync_alerts() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_orders_sync_alerts() FROM PUBLIC;

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT ON public.sales, public.daily_product_sales TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.adjust_product_stock(UUID, INTEGER, TEXT, TEXT) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.create_purchase_orders(JSONB) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.receive_order(UUID) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.cancel_order(UUID) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.record_sale(UUID, INTEGER) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.upsert_product(TEXT, TEXT, NUMERIC, INTEGER, TIMESTAMPTZ, INTEGER, UUID) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.resolve_alert(UUID) TO %I', r);
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.sync_product_alerts(UUID) FROM %I', r);
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.refresh_demand_signals(UUID) FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 5. Lock down direct writes (reads stay public; writes go through RPCs)
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Public insert access for products" ON public.products;
DROP POLICY IF EXISTS "Public update access for products" ON public.products;
DROP POLICY IF EXISTS "Public delete access for products" ON public.products;
DROP POLICY IF EXISTS "Public insert access for alerts" ON public.alerts;
DROP POLICY IF EXISTS "Public update access for alerts" ON public.alerts;
DROP POLICY IF EXISTS "Public delete access for alerts" ON public.alerts;
DROP POLICY IF EXISTS "Public insert access for orders" ON public.orders;
DROP POLICY IF EXISTS "Public update access for orders" ON public.orders;
DROP POLICY IF EXISTS "Public delete access for orders" ON public.orders;

-- ---------------------------------------------------------------------
-- 6. Realtime
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['products', 'alerts', 'orders', 'sales'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 7. Demo sales history (only when the table is empty)
--    28 days per product, scaled by the seeded demand level, with a
--    weekend lift and a recent spike on Haldiram Bhujia.
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sales) THEN
    PERFORM setseed(0.42);
    INSERT INTO public.sales (product_id, quantity, unit_price, sold_at)
    SELECT
      p.id,
      GREATEST(1, ROUND(
        (CASE p.demand_level WHEN 'high' THEN 18 WHEN 'medium' THEN 9 ELSE 4 END)
        * (CASE WHEN EXTRACT(ISODOW FROM d.day) IN (6, 7) THEN 1.35 ELSE 1.0 END)
        * (CASE WHEN p.name ILIKE '%Bhujia%' AND d.offset_days <= 3 THEN 2.0 ELSE 1.0 END)
        * (0.75 + random() * 0.5)
      ))::integer,
      p.price,
      d.day + make_interval(hours => 8 + floor(random() * 14)::integer, mins => floor(random() * 60)::integer)
    FROM public.products p
    CROSS JOIN LATERAL (
      SELECT g AS offset_days,
             ((now() AT TIME ZONE 'Asia/Kolkata')::date - g)::timestamp AT TIME ZONE 'Asia/Kolkata' AS day
      FROM generate_series(1, 28) g
    ) d;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 8. Replace the old static seed alerts with engine-generated ones
-- ---------------------------------------------------------------------
UPDATE public.alerts SET is_resolved = true
 WHERE is_resolved = false AND (product_id IS NULL OR type IN ('insight', 'low'));

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.products LOOP
    PERFORM public.sync_product_alerts(r.id);
    PERFORM public.refresh_demand_signals(r.id);
  END LOOP;
END $$;
