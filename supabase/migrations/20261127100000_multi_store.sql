-- =====================================================================
-- DarkStore AI — multi-store support
--   * stores table; every product / sale / order / alert belongs to a store
--   * existing data is backfilled into store DS-01
--   * child rows inherit store_id from their product automatically
--   * inter-store stock transfers (transfer_stock) and store creation RPCs
--   * a second demo store (DS-02) with its own stock profile and sales
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Stores
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{2,16}$'),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  city TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read access for stores" ON public.stores;
CREATE POLICY "Public read access for stores" ON public.stores FOR SELECT USING (true);
ALTER TABLE public.stores REPLICA IDENTITY FULL;

INSERT INTO public.stores (code, name, city)
VALUES ('DS-01', 'Koramangala Dark Store', 'Bengaluru')
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. store_id on every operational table (+ backfill)
-- ---------------------------------------------------------------------
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.sales    ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.orders   ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;
ALTER TABLE public.alerts   ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE;

UPDATE public.products SET store_id = (SELECT id FROM public.stores WHERE code = 'DS-01') WHERE store_id IS NULL;
UPDATE public.sales s  SET store_id = p.store_id FROM public.products p WHERE s.product_id = p.id AND s.store_id IS NULL;
UPDATE public.orders o SET store_id = p.store_id FROM public.products p WHERE o.product_id = p.id AND o.store_id IS NULL;
UPDATE public.alerts a SET store_id = p.store_id FROM public.products p WHERE a.product_id = p.id AND a.store_id IS NULL;
-- Rows without a product (e.g. the old aggregate alert) go to the default store.
UPDATE public.orders SET store_id = (SELECT id FROM public.stores WHERE code = 'DS-01') WHERE store_id IS NULL;
UPDATE public.alerts SET store_id = (SELECT id FROM public.stores WHERE code = 'DS-01') WHERE store_id IS NULL;

ALTER TABLE public.products ALTER COLUMN store_id SET NOT NULL;
ALTER TABLE public.sales    ALTER COLUMN store_id SET NOT NULL;
ALTER TABLE public.orders   ALTER COLUMN store_id SET NOT NULL;
ALTER TABLE public.alerts   ALTER COLUMN store_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS products_store_name_key ON public.products (store_id, lower(name));
CREATE INDEX IF NOT EXISTS sales_store_sold_at_idx ON public.sales (store_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS orders_store_status_idx ON public.orders (store_id, status);
CREATE INDEX IF NOT EXISTS alerts_store_unresolved_idx ON public.alerts (store_id) WHERE is_resolved = false;

-- Child rows inherit their product's store.
CREATE OR REPLACE FUNCTION public.trg_set_store_from_product()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.product_id IS NOT NULL THEN
    SELECT store_id INTO NEW.store_id FROM public.products WHERE id = NEW.product_id;
  END IF;
  IF NEW.store_id IS NULL THEN
    RAISE EXCEPTION 'store_id is required';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_set_store_from_product() FROM PUBLIC;

DROP TRIGGER IF EXISTS sales_set_store ON public.sales;
CREATE TRIGGER sales_set_store BEFORE INSERT OR UPDATE OF product_id ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.trg_set_store_from_product();
DROP TRIGGER IF EXISTS orders_set_store ON public.orders;
CREATE TRIGGER orders_set_store BEFORE INSERT OR UPDATE OF product_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_set_store_from_product();
DROP TRIGGER IF EXISTS alerts_set_store ON public.alerts;
CREATE TRIGGER alerts_set_store BEFORE INSERT OR UPDATE OF product_id ON public.alerts
  FOR EACH ROW EXECUTE FUNCTION public.trg_set_store_from_product();

-- Daily sales view gains store_id (appended so the view can be replaced in place).
CREATE OR REPLACE VIEW public.daily_product_sales
WITH (security_invoker = true) AS
SELECT
  s.product_id,
  (s.sold_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
  SUM(s.quantity)::integer AS units,
  SUM(s.quantity * s.unit_price)::numeric(12,2) AS revenue,
  s.store_id
FROM public.sales s
GROUP BY s.store_id, s.product_id, (s.sold_at AT TIME ZONE 'Asia/Kolkata')::date;

-- Transfers are a new kind of stock movement.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_order_type_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_order_type_check
  CHECK (order_type IN ('restock', 'adjustment', 'generated', 'transfer_in', 'transfer_out'));

-- ---------------------------------------------------------------------
-- 3. RPCs
-- ---------------------------------------------------------------------

-- upsert_product now needs a store when creating.
DROP FUNCTION IF EXISTS public.upsert_product(TEXT, TEXT, NUMERIC, INTEGER, TIMESTAMPTZ, INTEGER, UUID);

CREATE OR REPLACE FUNCTION public.upsert_product(
  p_name TEXT,
  p_category TEXT,
  p_price NUMERIC,
  p_reorder_threshold INTEGER,
  p_expiry_date TIMESTAMP WITH TIME ZONE DEFAULT NULL,
  p_initial_stock INTEGER DEFAULT 0,
  p_id UUID DEFAULT NULL,
  p_store_id UUID DEFAULT NULL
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
    IF p_store_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.stores WHERE id = p_store_id) THEN
      RAISE EXCEPTION 'A valid store is required';
    END IF;
    IF p_initial_stock IS NULL OR p_initial_stock < 0 OR p_initial_stock > 100000 THEN
      RAISE EXCEPTION 'Invalid initial stock';
    END IF;
    IF EXISTS (SELECT 1 FROM public.products WHERE store_id = p_store_id AND lower(name) = lower(trim(p_name))) THEN
      RAISE EXCEPTION 'A product with this name already exists in this store';
    END IF;
    INSERT INTO public.products (store_id, name, category, price, reorder_threshold, expiry_date, stock, demand_level)
    VALUES (p_store_id, trim(p_name), trim(p_category), p_price, p_reorder_threshold, p_expiry_date, p_initial_stock, 'low')
    RETURNING id INTO v_id;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.products a JOIN public.products b ON b.store_id = a.store_id
      WHERE a.id = p_id AND b.id <> p_id AND lower(b.name) = lower(trim(p_name))
    ) THEN
      RAISE EXCEPTION 'A product with this name already exists in this store';
    END IF;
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

CREATE OR REPLACE FUNCTION public.create_store(p_code TEXT, p_name TEXT, p_city TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := upper(trim(p_code));
  v_id UUID;
BEGIN
  IF v_code IS NULL OR v_code !~ '^[A-Z0-9-]{2,16}$' THEN
    RAISE EXCEPTION 'Store code must be 2-16 letters, digits or dashes';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 OR length(p_name) > 80 THEN
    RAISE EXCEPTION 'Store name is required (max 80 characters)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stores WHERE code = v_code) THEN
    RAISE EXCEPTION 'Store code % is already in use', v_code;
  END IF;
  INSERT INTO public.stores (code, name, city)
  VALUES (v_code, trim(p_name), NULLIF(left(trim(p_city), 60), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Move stock from a product in one store to the same product (matched by
-- name) in another store, creating it there if needed. Atomic.
CREATE OR REPLACE FUNCTION public.transfer_stock(
  p_from_product_id UUID,
  p_to_store_id UUID,
  p_quantity INTEGER,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  src public.products%ROWTYPE;
  v_from_code TEXT;
  v_to_code TEXT;
  v_to_id UUID;
  v_to_stock INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 100000 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 100000';
  END IF;
  SELECT code INTO v_to_code FROM public.stores WHERE id = p_to_store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Destination store not found'; END IF;

  UPDATE public.products SET stock = stock - p_quantity
   WHERE id = p_from_product_id AND stock >= p_quantity
  RETURNING * INTO src;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.products WHERE id = p_from_product_id) THEN
      RAISE EXCEPTION 'Not enough stock to transfer';
    END IF;
    RAISE EXCEPTION 'Product not found';
  END IF;
  IF src.store_id = p_to_store_id THEN
    RAISE EXCEPTION 'Source and destination store are the same';
  END IF;
  SELECT code INTO v_from_code FROM public.stores WHERE id = src.store_id;

  SELECT id INTO v_to_id FROM public.products
   WHERE store_id = p_to_store_id AND lower(name) = lower(src.name)
   FOR UPDATE;
  IF v_to_id IS NULL THEN
    INSERT INTO public.products (store_id, name, category, price, reorder_threshold, expiry_date, stock, demand_level)
    VALUES (p_to_store_id, src.name, src.category, src.price, src.reorder_threshold, src.expiry_date, 0, 'low')
    RETURNING id INTO v_to_id;
  END IF;

  UPDATE public.products SET stock = stock + p_quantity WHERE id = v_to_id RETURNING stock INTO v_to_stock;

  INSERT INTO public.orders (product_id, quantity, order_type, status, notes) VALUES
    (src.id, p_quantity, 'transfer_out', 'completed',
     COALESCE(NULLIF(left(trim(p_notes), 500), ''), 'Transfer to ' || v_to_code)),
    (v_to_id, p_quantity, 'transfer_in', 'completed',
     COALESCE(NULLIF(left(trim(p_notes), 500), ''), 'Transfer from ' || v_from_code));

  RETURN jsonb_build_object('from_stock', src.stock, 'to_stock', v_to_stock, 'to_product_id', v_to_id);
END;
$$;

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT ON public.stores, public.daily_product_sales TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.upsert_product(TEXT, TEXT, NUMERIC, INTEGER, TIMESTAMPTZ, INTEGER, UUID, UUID) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.create_store(TEXT, TEXT, TEXT) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.transfer_stock(UUID, UUID, INTEGER, TEXT) TO %I', r);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 4. Realtime
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'stores') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.stores;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 5. Second demo store: same catalogue, different stock & demand profile,
--    so the network view has real transfer opportunities.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_src UUID;
  v_dst UUID;
  r RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM public.stores WHERE code = 'DS-02') THEN RETURN; END IF;
  SELECT id INTO v_src FROM public.stores WHERE code = 'DS-01';

  INSERT INTO public.stores (code, name, city) VALUES ('DS-02', 'Indiranagar Dark Store', 'Bengaluru')
  RETURNING id INTO v_dst;

  INSERT INTO public.products (store_id, name, category, stock, reorder_threshold, price, expiry_date, demand_level)
  SELECT v_dst, p.name, p.category,
         CASE
           WHEN p.name ILIKE 'Red Bull%' THEN 140
           WHEN p.name ILIKE 'Lays%' THEN 160
           WHEN p.name ILIKE 'Haldiram%' THEN 130
           WHEN p.name ILIKE 'Amul Milk%' THEN 18
           WHEN p.name ILIKE 'Coca Cola%' THEN 60
           WHEN p.name ILIKE 'Parle-G%' THEN 30
           WHEN p.name ILIKE 'Britannia%' THEN 45
           ELSE 70
         END,
         p.reorder_threshold, p.price,
         CASE WHEN p.expiry_date IS NOT NULL THEN now() + interval '10 days' END,
         p.demand_level
    FROM public.products p
   WHERE p.store_id = v_src;

  -- 28 days of sales. Energy drinks and chips sell slower here; milk and cola faster.
  PERFORM setseed(0.7);
  INSERT INTO public.sales (product_id, quantity, unit_price, sold_at)
  SELECT
    p.id,
    GREATEST(1, ROUND(
      (CASE p.demand_level WHEN 'high' THEN 18 WHEN 'medium' THEN 9 ELSE 4 END)
      * (CASE
           WHEN p.name ILIKE 'Red Bull%' THEN 0.35
           WHEN p.name ILIKE 'Lays%' THEN 0.45
           WHEN p.name ILIKE 'Haldiram%' THEN 0.5
           WHEN p.name ILIKE 'Amul Milk%' THEN 1.2
           WHEN p.name ILIKE 'Coca Cola%' THEN 1.6
           ELSE 0.85
         END)
      * (CASE WHEN EXTRACT(ISODOW FROM d.day) IN (6, 7) THEN 1.3 ELSE 1.0 END)
      * (0.75 + random() * 0.5)
    ))::integer,
    p.price,
    d.day + make_interval(hours => 8 + floor(random() * 14)::integer, mins => floor(random() * 60)::integer)
  FROM public.products p
  CROSS JOIN LATERAL (
    SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date - g)::timestamp AT TIME ZONE 'Asia/Kolkata' AS day
    FROM generate_series(1, 28) g
  ) d
  WHERE p.store_id = v_dst;

  FOR r IN SELECT id FROM public.products WHERE store_id = v_dst LOOP
    PERFORM public.sync_product_alerts(r.id);
    PERFORM public.refresh_demand_signals(r.id);
  END LOOP;
END $$;
