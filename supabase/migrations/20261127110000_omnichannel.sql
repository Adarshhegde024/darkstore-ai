-- =====================================================================
-- DarkStore AI — omnichannel inventory hub
--
-- One physical stock pool per store, sold on many delivery apps at once.
--   channels            Swiggy Instamart, Blinkit, Zepto, Flipkart Minutes, ...
--   store_channels      which store sells on which channel + safety buffer
--   channel_listings    product x channel: external SKU, price, published qty
--                       (auto-recomputed whenever stock changes -> "pending" sync)
--   channel_orders      orders from every channel, one lifecycle
--   channel_events      real-time activity log
--
-- ingest_channel_order() is atomic, idempotent and oversell-safe: an order
-- either reserves all its stock or is rejected; the same external order id
-- is never processed twice. Cancelling returns stock to the shared pool,
-- which re-publishes availability to every channel.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]{2,32}$'),
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('quick_commerce', 'marketplace', 'food', 'direct')),
  color TEXT NOT NULL DEFAULT '#8b5cf6' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 100),
  sla_minutes INTEGER NOT NULL DEFAULT 15 CHECK (sla_minutes > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Webhook signing secrets: never readable through the public API.
CREATE TABLE IF NOT EXISTS public.channel_secrets (
  channel_id UUID PRIMARY KEY REFERENCES public.channels(id) ON DELETE CASCADE,
  webhook_secret TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.store_channels (
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  is_live BOOLEAN NOT NULL DEFAULT false,
  buffer_pct INTEGER NOT NULL DEFAULT 0 CHECK (buffer_pct BETWEEN 0 AND 90),
  buffer_units INTEGER NOT NULL DEFAULT 0 CHECK (buffer_units BETWEEN 0 AND 1000),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, channel_id)
);

CREATE TABLE IF NOT EXISTS public.channel_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  external_sku TEXT NOT NULL,
  price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  is_listed BOOLEAN NOT NULL DEFAULT true,
  published_qty INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'in_sync', 'error')),
  sync_error TEXT,
  last_synced_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (product_id, channel_id),
  UNIQUE (channel_id, store_id, external_sku)
);
CREATE INDEX IF NOT EXISTS channel_listings_store_idx ON public.channel_listings (store_id, channel_id);
CREATE INDEX IF NOT EXISTS channel_listings_pending_idx ON public.channel_listings (store_id) WHERE sync_status <> 'in_sync';

CREATE TABLE IF NOT EXISTS public.channel_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  external_order_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'accepted', 'packed', 'dispatched', 'delivered', 'cancelled', 'rejected')),
  customer_area TEXT,
  item_count INTEGER NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  reject_reason TEXT,
  placed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  accepted_at TIMESTAMP WITH TIME ZONE,
  delivered_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (channel_id, external_order_id)
);
CREATE INDEX IF NOT EXISTS channel_orders_store_idx ON public.channel_orders (store_id, placed_at DESC);

CREATE TABLE IF NOT EXISTS public.channel_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.channel_orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  listing_id UUID REFERENCES public.channel_listings(id) ON DELETE SET NULL,
  external_sku TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0)
);
CREATE INDEX IF NOT EXISTS channel_order_items_order_idx ON public.channel_order_items (order_id);

CREATE TABLE IF NOT EXISTS public.channel_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES public.channels(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('order_in', 'order_rejected', 'order_status', 'sync', 'sync_error', 'config')),
  message TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS channel_events_store_idx ON public.channel_events (store_id, created_at DESC);

-- Sales know which channel (and channel order) they came from.
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS channel_id UUID REFERENCES public.channels(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS channel_order_id UUID REFERENCES public.channel_orders(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS sales_channel_idx ON public.sales (store_id, channel_id, sold_at DESC);

-- Daily units & revenue per store and channel.
CREATE OR REPLACE VIEW public.daily_channel_sales
WITH (security_invoker = true) AS
SELECT
  s.store_id,
  s.channel_id,
  (s.sold_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
  SUM(s.quantity)::integer AS units,
  SUM(s.quantity * s.unit_price)::numeric(12,2) AS revenue
FROM public.sales s
GROUP BY s.store_id, s.channel_id, (s.sold_at AT TIME ZONE 'Asia/Kolkata')::date;

-- ---------------------------------------------------------------------
-- 2. RLS: public read, writes via RPCs; secrets fully private
-- ---------------------------------------------------------------------
ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['channels', 'store_channels', 'channel_listings', 'channel_orders', 'channel_order_items', 'channel_events'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Public read access for %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Public read access for %1$s" ON public.%1$I FOR SELECT USING (true)', t);
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 3. Stock publishing: listings follow the shared stock pool
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.channel_available_qty(p_stock INTEGER, p_buffer_pct INTEGER, p_buffer_units INTEGER)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT GREATEST(0, floor(GREATEST(p_stock, 0) * (100 - p_buffer_pct) / 100.0)::integer - p_buffer_units);
$$;

-- Recompute what a listing should show the channel; flag it for sync on change.
CREATE OR REPLACE FUNCTION public.trg_listing_compute()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stock INTEGER;
  sc public.store_channels%ROWTYPE;
  v_qty INTEGER;
BEGIN
  SELECT stock INTO v_stock FROM public.products WHERE id = NEW.product_id;
  SELECT * INTO sc FROM public.store_channels WHERE store_id = NEW.store_id AND channel_id = NEW.channel_id;
  v_qty := CASE
    WHEN NEW.is_listed AND COALESCE(sc.is_live, false)
      THEN public.channel_available_qty(COALESCE(v_stock, 0), sc.buffer_pct, sc.buffer_units)
    ELSE 0
  END;

  IF TG_OP = 'INSERT'
     OR v_qty IS DISTINCT FROM OLD.published_qty
     OR NEW.is_listed IS DISTINCT FROM OLD.is_listed
     OR NEW.price IS DISTINCT FROM OLD.price THEN
    NEW.published_qty := v_qty;
    NEW.sync_status := 'pending';
    NEW.sync_error := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS channel_listings_compute ON public.channel_listings;
CREATE TRIGGER channel_listings_compute
  BEFORE INSERT OR UPDATE ON public.channel_listings
  FOR EACH ROW EXECUTE FUNCTION public.trg_listing_compute();

CREATE OR REPLACE FUNCTION public.make_external_sku(p_channel_code TEXT, p_product_id UUID)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT upper(left(p_channel_code, 3)) || '-' || upper(left(replace(p_product_id::text, '-', ''), 8));
$$;

-- New product -> listed on every channel its store is connected to.
-- Stock / price change -> every listing of that product re-publishes.
CREATE OR REPLACE FUNCTION public.trg_products_channel_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.channel_listings (store_id, product_id, channel_id, external_sku, price)
    SELECT NEW.store_id, NEW.id, c.id, public.make_external_sku(c.code, NEW.id), NEW.price
      FROM public.store_channels sc JOIN public.channels c ON c.id = sc.channel_id
     WHERE sc.store_id = NEW.store_id
    ON CONFLICT (product_id, channel_id) DO NOTHING;
  ELSE
    IF NEW.price IS DISTINCT FROM OLD.price THEN
      -- Listings that tracked the base price follow it; custom channel prices are kept.
      UPDATE public.channel_listings SET price = NEW.price WHERE product_id = NEW.id AND price = OLD.price;
    END IF;
    IF NEW.stock IS DISTINCT FROM OLD.stock THEN
      UPDATE public.channel_listings SET updated_at = now() WHERE product_id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS products_channel_sync ON public.products;
CREATE TRIGGER products_channel_sync
  AFTER INSERT OR UPDATE OF stock, price ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_products_channel_sync();

-- Connecting a store to a channel lists its catalogue; changing buffers or
-- going live/paused re-publishes every listing on that channel.
CREATE OR REPLACE FUNCTION public.trg_store_channels_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.channel_listings (store_id, product_id, channel_id, external_sku, price)
    SELECT NEW.store_id, p.id, NEW.channel_id, public.make_external_sku(c.code, p.id), p.price
      FROM public.products p, public.channels c
     WHERE p.store_id = NEW.store_id AND c.id = NEW.channel_id
    ON CONFLICT (product_id, channel_id) DO NOTHING;
  ELSE
    UPDATE public.channel_listings SET updated_at = now()
     WHERE store_id = NEW.store_id AND channel_id = NEW.channel_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS store_channels_sync ON public.store_channels;
CREATE TRIGGER store_channels_sync
  AFTER INSERT OR UPDATE ON public.store_channels
  FOR EACH ROW EXECUTE FUNCTION public.trg_store_channels_sync();

-- New stores get a (paused) connection row for every active channel.
CREATE OR REPLACE FUNCTION public.trg_stores_add_channels()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.store_channels (store_id, channel_id, is_live)
  SELECT NEW.id, c.id, false FROM public.channels c WHERE c.is_active
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS stores_add_channels ON public.stores;
CREATE TRIGGER stores_add_channels
  AFTER INSERT ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.trg_stores_add_channels();

-- Sales with no channel (POS / manual) are attributed to the direct channel.
CREATE OR REPLACE FUNCTION public.trg_sales_default_channel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.channel_id IS NULL THEN
    SELECT id INTO NEW.channel_id FROM public.channels WHERE code = 'direct';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sales_default_channel ON public.sales;
CREATE TRIGGER sales_default_channel
  BEFORE INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.trg_sales_default_channel();

-- ---------------------------------------------------------------------
-- 4. Order ingestion (called by the channel gateway with the service role)
-- ---------------------------------------------------------------------
-- p_items: [{"sku": "ZEP-1A2B3C4D", "quantity": 2, "unit_price": 20.00}, ...]
-- unit_price is optional (defaults to the listing price).
CREATE OR REPLACE FUNCTION public.ingest_channel_order(
  p_channel_code TEXT,
  p_store_code TEXT,
  p_external_order_id TEXT,
  p_items JSONB,
  p_customer_area TEXT DEFAULT NULL,
  p_placed_at TIMESTAMP WITH TIME ZONE DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ch public.channels%ROWTYPE;
  st public.stores%ROWTYPE;
  sc public.store_channels%ROWTYPE;
  l public.channel_listings%ROWTYPE;
  v_order public.channel_orders%ROWTYPE;
  v_item JSONB;
  v_qty INTEGER;
  v_price NUMERIC;
  v_name TEXT;
  v_total NUMERIC := 0;
  v_count INTEGER := 0;
  v_reason TEXT;
BEGIN
  SELECT * INTO ch FROM public.channels WHERE code = lower(trim(p_channel_code)) AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive channel: %', p_channel_code; END IF;
  SELECT * INTO st FROM public.stores WHERE code = upper(trim(p_store_code));
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown store: %', p_store_code; END IF;
  IF p_external_order_id IS NULL OR length(trim(p_external_order_id)) = 0 OR length(p_external_order_id) > 80 THEN
    RAISE EXCEPTION 'external_order_id is required (max 80 characters)';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'An order needs 1 to 50 items';
  END IF;

  -- Idempotency: channels retry webhooks; never double-process.
  SELECT * INTO v_order FROM public.channel_orders WHERE channel_id = ch.id AND external_order_id = trim(p_external_order_id);
  IF FOUND THEN
    RETURN jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'duplicate', true, 'reason', v_order.reject_reason);
  END IF;

  INSERT INTO public.channel_orders (store_id, channel_id, external_order_id, status, customer_area, placed_at)
  VALUES (st.id, ch.id, trim(p_external_order_id), 'received', left(p_customer_area, 80), COALESCE(p_placed_at, now()))
  RETURNING * INTO v_order;

  SELECT * INTO sc FROM public.store_channels WHERE store_id = st.id AND channel_id = ch.id;
  IF NOT FOUND OR NOT sc.is_live THEN
    v_reason := ch.name || ' is paused for this store';
  ELSE
    -- All-or-nothing: any failure rolls back every stock reservation in this block.
    BEGIN
      FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_qty := (v_item->>'quantity')::integer;
        IF v_qty IS NULL OR v_qty < 1 OR v_qty > 100 THEN
          RAISE EXCEPTION 'Invalid quantity for SKU %', v_item->>'sku';
        END IF;
        SELECT * INTO l FROM public.channel_listings
         WHERE channel_id = ch.id AND store_id = st.id AND external_sku = v_item->>'sku';
        IF NOT FOUND THEN RAISE EXCEPTION 'Unknown SKU %', v_item->>'sku'; END IF;
        IF NOT l.is_listed THEN RAISE EXCEPTION 'SKU % is not listed', l.external_sku; END IF;
        v_price := COALESCE((v_item->>'unit_price')::numeric, l.price);

        UPDATE public.products SET stock = stock - v_qty
         WHERE id = l.product_id AND stock >= v_qty
        RETURNING name INTO v_name;
        IF NOT FOUND THEN
          SELECT name INTO v_name FROM public.products WHERE id = l.product_id;
          RAISE EXCEPTION 'Out of stock: %', v_name;
        END IF;

        INSERT INTO public.channel_order_items (order_id, product_id, listing_id, external_sku, name, quantity, unit_price)
        VALUES (v_order.id, l.product_id, l.id, l.external_sku, v_name, v_qty, v_price);
        INSERT INTO public.sales (product_id, quantity, unit_price, channel_id, channel_order_id)
        VALUES (l.product_id, v_qty, v_price, ch.id, v_order.id);

        v_total := v_total + v_qty * v_price;
        v_count := v_count + v_qty;
      END LOOP;
    EXCEPTION
      WHEN raise_exception OR invalid_text_representation OR numeric_value_out_of_range THEN
        v_reason := SQLERRM;
    END;
  END IF;

  IF v_reason IS NULL THEN
    UPDATE public.channel_orders
       SET status = 'accepted', accepted_at = now(), total = v_total, item_count = v_count, updated_at = now()
     WHERE id = v_order.id;
    INSERT INTO public.channel_events (store_id, channel_id, kind, message)
    VALUES (st.id, ch.id, 'order_in',
            ch.name || ' order ' || v_order.external_order_id || ' accepted · ' || v_count || ' item(s) · ₹' || round(v_total));
    PERFORM public.refresh_demand_signals(i.product_id)
       FROM (SELECT DISTINCT product_id FROM public.channel_order_items WHERE order_id = v_order.id) i;
    RETURN jsonb_build_object('order_id', v_order.id, 'status', 'accepted', 'duplicate', false, 'total', v_total);
  END IF;

  UPDATE public.channel_orders SET status = 'rejected', reject_reason = v_reason, updated_at = now() WHERE id = v_order.id;
  INSERT INTO public.channel_events (store_id, channel_id, kind, message)
  VALUES (st.id, ch.id, 'order_rejected', ch.name || ' order ' || v_order.external_order_id || ' rejected: ' || v_reason);
  RETURN jsonb_build_object('order_id', v_order.id, 'status', 'rejected', 'duplicate', false, 'reason', v_reason);
END;
$$;

-- Order lifecycle. Cancelling returns stock to the shared pool (and removes
-- the sale), which immediately re-publishes availability on every channel.
CREATE OR REPLACE FUNCTION public.update_channel_order_status(
  p_order_id UUID,
  p_status TEXT,
  p_source TEXT DEFAULT 'store'
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.channel_orders%ROWTYPE;
  v_channel TEXT;
  v_allowed TEXT[];
BEGIN
  IF p_source NOT IN ('store', 'channel', 'simulator') THEN
    RAISE EXCEPTION 'Invalid source';
  END IF;
  SELECT * INTO o FROM public.channel_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;

  v_allowed := CASE o.status
    WHEN 'accepted' THEN ARRAY['packed', 'cancelled']
    WHEN 'packed' THEN ARRAY['dispatched', 'cancelled']
    WHEN 'dispatched' THEN ARRAY['delivered']
    ELSE ARRAY[]::TEXT[]
  END;
  IF NOT (p_status = ANY (v_allowed)) THEN
    RAISE EXCEPTION 'Cannot move an order from % to %', o.status, p_status;
  END IF;

  IF p_status = 'cancelled' THEN
    UPDATE public.products p SET stock = p.stock + i.qty
      FROM (SELECT product_id, SUM(quantity) AS qty FROM public.channel_order_items
             WHERE order_id = o.id AND product_id IS NOT NULL GROUP BY product_id) i
     WHERE p.id = i.product_id;
    DELETE FROM public.sales WHERE channel_order_id = o.id;
  END IF;

  UPDATE public.channel_orders
     SET status = p_status,
         delivered_at = CASE WHEN p_status = 'delivered' THEN now() ELSE delivered_at END,
         updated_at = now()
   WHERE id = o.id;

  SELECT name INTO v_channel FROM public.channels WHERE id = o.channel_id;
  INSERT INTO public.channel_events (store_id, channel_id, kind, message)
  VALUES (o.store_id, o.channel_id, 'order_status',
          v_channel || ' order ' || o.external_order_id || ' → ' || p_status
          || CASE WHEN p_status = 'cancelled' THEN ' (stock returned)' ELSE '' END
          || CASE WHEN p_source <> 'store' THEN ' · by ' || p_source ELSE '' END);
  RETURN p_status;
END;
$$;

-- Connect / pause a channel for a store and set its safety buffer.
CREATE OR REPLACE FUNCTION public.set_store_channel(
  p_store_id UUID,
  p_channel_id UUID,
  p_is_live BOOLEAN,
  p_buffer_pct INTEGER DEFAULT 0,
  p_buffer_units INTEGER DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
BEGIN
  IF p_buffer_pct IS NULL OR p_buffer_pct < 0 OR p_buffer_pct > 90 THEN
    RAISE EXCEPTION 'Buffer %% must be between 0 and 90';
  END IF;
  IF p_buffer_units IS NULL OR p_buffer_units < 0 OR p_buffer_units > 1000 THEN
    RAISE EXCEPTION 'Buffer units must be between 0 and 1000';
  END IF;
  SELECT name INTO v_name FROM public.channels WHERE id = p_channel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Channel not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stores WHERE id = p_store_id) THEN RAISE EXCEPTION 'Store not found'; END IF;

  INSERT INTO public.store_channels (store_id, channel_id, is_live, buffer_pct, buffer_units, updated_at)
  VALUES (p_store_id, p_channel_id, p_is_live, p_buffer_pct, p_buffer_units, now())
  ON CONFLICT (store_id, channel_id) DO UPDATE
    SET is_live = EXCLUDED.is_live, buffer_pct = EXCLUDED.buffer_pct,
        buffer_units = EXCLUDED.buffer_units, updated_at = now();

  INSERT INTO public.channel_events (store_id, channel_id, kind, message)
  VALUES (p_store_id, p_channel_id, 'config',
          v_name || CASE WHEN p_is_live THEN ' live' ELSE ' paused' END
          || ' · buffer ' || p_buffer_pct || '% + ' || p_buffer_units || ' units');
END;
$$;

CREATE OR REPLACE FUNCTION public.set_listing(p_listing_id UUID, p_is_listed BOOLEAN, p_price NUMERIC DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_price IS NOT NULL AND (p_price < 0 OR p_price > 1000000) THEN
    RAISE EXCEPTION 'Invalid price';
  END IF;
  UPDATE public.channel_listings
     SET is_listed = COALESCE(p_is_listed, is_listed), price = COALESCE(p_price, price)
   WHERE id = p_listing_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
END;
$$;

-- Called by the gateway after pushing stock to a channel.
CREATE OR REPLACE FUNCTION public.complete_listing_sync(p_listing_ids UUID[], p_ok BOOLEAN, p_error TEXT DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.channel_listings
     SET sync_status = CASE WHEN p_ok THEN 'in_sync' ELSE 'error' END,
         sync_error = CASE WHEN p_ok THEN NULL ELSE left(p_error, 300) END,
         last_synced_at = CASE WHEN p_ok THEN now() ELSE last_synced_at END
   WHERE id = ANY (p_listing_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------
-- 5. Permissions
-- ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.ingest_channel_order(TEXT, TEXT, TEXT, JSONB, TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_listing_sync(UUID[], BOOLEAN, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_listing_compute() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_products_channel_sync() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_store_channels_sync() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_stores_add_channels() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_sales_default_channel() FROM PUBLIC;

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT ON public.channels, public.store_channels, public.channel_listings, public.channel_orders, public.channel_order_items, public.channel_events, public.daily_channel_sales TO %I', r);
      EXECUTE format('REVOKE ALL ON public.channel_secrets FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.ingest_channel_order(TEXT, TEXT, TEXT, JSONB, TEXT, TIMESTAMPTZ) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.complete_listing_sync(UUID[], BOOLEAN, TEXT) FROM %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.update_channel_order_status(UUID, TEXT, TEXT) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.set_store_channel(UUID, UUID, BOOLEAN, INTEGER, INTEGER) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.set_listing(UUID, BOOLEAN, NUMERIC) TO %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.ingest_channel_order(TEXT, TEXT, TEXT, JSONB, TEXT, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.complete_listing_sync(UUID[], BOOLEAN, TEXT) TO service_role;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 6. Realtime
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['channels', 'store_channels', 'channel_listings', 'channel_orders', 'channel_events'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 7. Seed channels and connect the demo stores
--    Commission rates are placeholders: set them to your negotiated terms.
-- ---------------------------------------------------------------------
INSERT INTO public.channels (code, name, kind, color, commission_pct, sla_minutes) VALUES
  ('swiggy_instamart', 'Swiggy Instamart', 'quick_commerce', '#FC8019', 18, 10),
  ('blinkit',          'Blinkit (Zomato)', 'quick_commerce', '#F8CB46', 20, 10),
  ('zepto',            'Zepto',            'quick_commerce', '#7B2FF7', 18, 10),
  ('flipkart_minutes', 'Flipkart Minutes', 'quick_commerce', '#2874F0', 15, 15),
  ('amazon_now',       'Amazon Now',       'quick_commerce', '#FF9900', 15, 15),
  ('bigbasket',        'BigBasket BB Now', 'quick_commerce', '#84C225', 16, 15),
  ('direct',           'Own App / POS',    'direct',         '#8B5CF6', 0,  20)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.channel_secrets (channel_id, webhook_secret)
SELECT id, md5(random()::text || clock_timestamp()::text || id::text) || md5(random()::text || id::text)
  FROM public.channels
ON CONFLICT (channel_id) DO NOTHING;

-- DS-01 sells everywhere; DS-02 isn't on Flipkart Minutes or Amazon Now yet.
INSERT INTO public.store_channels (store_id, channel_id, is_live, buffer_pct, buffer_units)
SELECT s.id, c.id,
       NOT (s.code = 'DS-02' AND c.code IN ('flipkart_minutes', 'amazon_now')),
       CASE c.code WHEN 'amazon_now' THEN 10 WHEN 'flipkart_minutes' THEN 10 ELSE 0 END,
       CASE WHEN c.kind = 'quick_commerce' THEN 1 ELSE 0 END
  FROM public.stores s CROSS JOIN public.channels c
ON CONFLICT (store_id, channel_id) DO NOTHING;

-- Attribute historical sales to channels. Each seeded row is a whole
-- product-day, so split it across the store's live channels by typical market
-- share using systematic sampling (a random offset per row): unbiased on
-- average, and every row's units are preserved exactly.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.sales WHERE channel_id IS NULL) THEN
    PERFORM setseed(0.31);
    CREATE TEMP TABLE _unattributed ON COMMIT DROP AS
      SELECT *, random() AS r FROM public.sales WHERE channel_id IS NULL AND channel_order_id IS NULL;
    DELETE FROM public.sales WHERE id IN (SELECT id FROM _unattributed);

    WITH weights(code, w) AS (
      VALUES ('swiggy_instamart', 26), ('blinkit', 30), ('zepto', 22), ('flipkart_minutes', 6),
             ('amazon_now', 6), ('bigbasket', 5), ('direct', 5)
    ),
    live AS (
      SELECT sc.store_id, c.id AS channel_id, w.w,
             SUM(w.w) OVER (PARTITION BY sc.store_id ORDER BY c.code) AS cum,
             SUM(w.w) OVER (PARTITION BY sc.store_id) AS total,
             row_number() OVER (PARTITION BY sc.store_id ORDER BY c.code) AS rnk
        FROM public.store_channels sc
        JOIN public.channels c ON c.id = sc.channel_id
        JOIN weights w ON w.code = c.code
       WHERE sc.is_live
    ),
    parts AS (
      SELECT u.product_id, u.unit_price, u.sold_at, live.channel_id, live.rnk,
             (floor(u.quantity * live.cum::numeric / live.total + u.r)
              - floor(u.quantity * (live.cum - live.w)::numeric / live.total + u.r))::integer AS q
        FROM _unattributed u JOIN live ON live.store_id = u.store_id
    )
    INSERT INTO public.sales (product_id, quantity, unit_price, sold_at, channel_id)
    SELECT product_id, q, unit_price, sold_at + make_interval(mins => (rnk * 7)::integer), channel_id
      FROM parts
     WHERE q > 0;
  END IF;
END $$;

-- A morning of channel orders for DS-01 so the hub isn't empty on first load.
DO $$
DECLARE
  i INTEGER;
  v_channel TEXT;
  v_sku TEXT;
  v_res JSONB;
BEGIN
  IF EXISTS (SELECT 1 FROM public.channel_orders) THEN RETURN; END IF;
  PERFORM setseed(0.53);
  FOR i IN 1..18 LOOP
    SELECT c.code INTO v_channel
      FROM public.store_channels sc JOIN public.channels c ON c.id = sc.channel_id
      JOIN public.stores s ON s.id = sc.store_id
     WHERE s.code = 'DS-01' AND sc.is_live AND c.code <> 'direct'
     ORDER BY random() LIMIT 1;
    SELECT l.external_sku INTO v_sku
      FROM public.channel_listings l JOIN public.channels c ON c.id = l.channel_id
      JOIN public.stores s ON s.id = l.store_id
      JOIN public.products p ON p.id = l.product_id
     WHERE s.code = 'DS-01' AND c.code = v_channel AND p.stock > 30
     ORDER BY random() LIMIT 1;
    v_res := public.ingest_channel_order(
      v_channel, 'DS-01', upper(left(v_channel, 3)) || '-' || (100000 + i * 7919)::text,
      jsonb_build_array(jsonb_build_object('sku', v_sku, 'quantity', 1 + floor(random() * 2)::integer)),
      (ARRAY['Koramangala 4th Block', 'HSR Layout', 'Ejipura', 'BTM 2nd Stage', 'Jakkasandra'])[1 + floor(random() * 5)::integer],
      now() - make_interval(mins => (18 - i) * 9));
  END LOOP;
  -- Older orders have already been delivered.
  UPDATE public.channel_orders SET status = 'delivered', delivered_at = placed_at + interval '12 minutes'
   WHERE status = 'accepted' AND placed_at < now() - interval '40 minutes';
  UPDATE public.channel_orders SET status = 'dispatched' WHERE status = 'accepted' AND placed_at < now() - interval '20 minutes';
END $$;

-- Everything published so far counts as synced.
UPDATE public.channel_listings SET sync_status = 'in_sync', last_synced_at = now() WHERE sync_status = 'pending';
