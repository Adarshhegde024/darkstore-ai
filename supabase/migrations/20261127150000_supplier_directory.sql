-- =====================================================================
-- DarkStore AI — Supplier Directory & Catalog Management
--
-- Features:
--   * Suppliers table (vendor registry with lead times, MOQs, payment terms)
--   * Link products to primary suppliers with cost price & MOQ enforcement
--   * Link purchase orders to suppliers with expected delivery date & costs
--   * RPCs for supplier management and MOQ-aware purchase ordering
--   * Seeded suppliers for dairy, bakery, snacks, staples, beverages, FMCG
-- =====================================================================

-- 1. Suppliers Table
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{2,16}$'),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  category TEXT NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 50),
  contact_person TEXT,
  email TEXT,
  phone TEXT,
  lead_time_days INTEGER NOT NULL DEFAULT 2 CHECK (lead_time_days BETWEEN 1 AND 30),
  min_order_qty INTEGER NOT NULL DEFAULT 10 CHECK (min_order_qty >= 1),
  min_order_value NUMERIC(10,2) DEFAULT 0 CHECK (min_order_value >= 0),
  payment_terms TEXT DEFAULT 'Net 15',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read suppliers" ON public.suppliers;
CREATE POLICY "Public read suppliers" ON public.suppliers FOR SELECT USING (true);
ALTER TABLE public.suppliers REPLICA IDENTITY FULL;

-- 2. Link products to suppliers
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cost_price NUMERIC(10,2) CHECK (cost_price >= 0);

CREATE INDEX IF NOT EXISTS products_supplier_id_idx ON public.products (supplier_id);

-- 3. Link purchase orders to suppliers
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expected_delivery_date DATE,
  ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(10,2) CHECK (unit_cost >= 0),
  ADD COLUMN IF NOT EXISTS total_cost NUMERIC(12,2) CHECK (total_cost >= 0);

CREATE INDEX IF NOT EXISTS orders_supplier_id_idx ON public.orders (supplier_id);

-- 4. Seed Standard Quick Commerce FMCG Suppliers
INSERT INTO public.suppliers (code, name, category, lead_time_days, min_order_qty, min_order_value, payment_terms, contact_person, email, phone)
VALUES
  ('SUP-AMUL-01', 'Amul Fresh Dairy Co-operative', 'Dairy', 1, 20, 1000.00, 'Net 7', 'Ramesh Patel', 'orders@amuldairy.in', '+91 98200 12345'),
  ('SUP-BRIT-02', 'Britannia Bakery & Bread Hub', 'Bakery', 1, 15, 600.00, 'Net 7', 'Sunil Thomas', 'dispatch@britannia-dist.in', '+91 98450 23456'),
  ('SUP-NESTLE-03', 'Nestle India Distribution', 'Beverages', 2, 24, 2500.00, 'Net 15', 'Kavita Menon', 'sales@nestledist.com', '+91 99100 34567'),
  ('SUP-ITC-04', 'ITC Foods & Savory Logistics', 'Snacks', 2, 20, 1500.00, 'Net 15', 'Deepak Verma', 'orders@itcfoods.in', '+91 97230 45678'),
  ('SUP-FORTUNE-05', 'Fortune Agri & Staples Hub', 'Staples', 3, 10, 3000.00, 'Net 30', 'Anand Kulkarni', 'supply@fortuneagro.in', '+91 98900 56789'),
  ('SUP-HUL-06', 'Hindustan Unilever Direct FMCG', 'Personal Care', 2, 12, 2000.00, 'Net 21', 'Priya Deshmukh', 'fmcg@hulsupply.in', '+91 98110 67890')
ON CONFLICT (code) DO NOTHING;

-- Map existing products to their category supplier and set default cost price
UPDATE public.products p
SET supplier_id = s.id,
    cost_price = round(p.price * 0.72, 2)
FROM public.suppliers s
WHERE lower(p.category) = lower(s.category)
  AND p.supplier_id IS NULL;

-- For any remaining products without a matched category, assign Fortune/ITC
UPDATE public.products p
SET supplier_id = (SELECT id FROM public.suppliers WHERE code = 'SUP-ITC-04' LIMIT 1),
    cost_price = round(p.price * 0.75, 2)
WHERE p.supplier_id IS NULL;

-- 5. Stored Procedures for Supplier Management
CREATE OR REPLACE FUNCTION public.upsert_supplier(
  p_id UUID DEFAULT NULL,
  p_code TEXT DEFAULT NULL,
  p_name TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_lead_time_days INTEGER DEFAULT 2,
  p_min_order_qty INTEGER DEFAULT 10,
  p_min_order_value NUMERIC DEFAULT 0,
  p_payment_terms TEXT DEFAULT 'Net 15',
  p_contact_person TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := COALESCE(p_id, gen_random_uuid());
  v_code TEXT := upper(trim(p_code));
BEGIN
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Supplier name is required';
  END IF;

  IF v_code IS NULL OR length(v_code) = 0 THEN
    v_code := 'SUP-' || upper(substr(regexp_replace(p_name, '[^a-zA-Z0-9]', '', 'g'), 1, 6)) || '-' || to_char(trunc(random() * 90 + 10), 'FM00');
  END IF;

  INSERT INTO public.suppliers (
    id, code, name, category, lead_time_days, min_order_qty, min_order_value,
    payment_terms, contact_person, email, phone, updated_at
  )
  VALUES (
    v_id, v_code, trim(p_name), COALESCE(trim(p_category), 'General'),
    p_lead_time_days, p_min_order_qty, COALESCE(p_min_order_value, 0),
    COALESCE(p_payment_terms, 'Net 15'), p_contact_person, p_email, p_phone, now()
  )
  ON CONFLICT (id) DO UPDATE SET
    code = EXCLUDED.code,
    name = EXCLUDED.name,
    category = EXCLUDED.category,
    lead_time_days = EXCLUDED.lead_time_days,
    min_order_qty = EXCLUDED.min_order_qty,
    min_order_value = EXCLUDED.min_order_value,
    payment_terms = EXCLUDED.payment_terms,
    contact_person = EXCLUDED.contact_person,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    updated_at = now();

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_supplier(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role, anon;

-- 6. MOQ and Supplier-Aware create_purchase_orders RPC
CREATE OR REPLACE FUNCTION public.create_purchase_orders(p_orders JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_count INTEGER := 0;
  v_product_id UUID;
  v_qty INTEGER;
  v_product RECORD;
  v_supplier RECORD;
  v_final_qty INTEGER;
  v_lead_time INTEGER := 2;
  v_delivery_date DATE;
  v_cost NUMERIC(10,2);
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_orders) LOOP
    v_product_id := (v_item->>'product_id')::UUID;
    v_qty := (v_item->>'quantity')::INTEGER;

    IF v_product_id IS NULL OR v_qty IS NULL OR v_qty <= 0 THEN
      CONTINUE;
    END IF;

    SELECT id, store_id, name, price, supplier_id, cost_price
    INTO v_product
    FROM public.products
    WHERE id = v_product_id;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    -- Lookup supplier constraints (MOQ and Lead Time)
    IF v_product.supplier_id IS NOT NULL THEN
      SELECT id, lead_time_days, min_order_qty
      INTO v_supplier
      FROM public.suppliers
      WHERE id = v_product.supplier_id;

      IF FOUND THEN
        v_lead_time := COALESCE(v_supplier.lead_time_days, 2);
        -- Enforce Supplier Minimum Order Quantity (MOQ)
        v_final_qty := GREATEST(v_qty, COALESCE(v_supplier.min_order_qty, 1));
      ELSE
        v_final_qty := v_qty;
      END IF;
    ELSE
      v_final_qty := v_qty;
    END IF;

    v_delivery_date := (now() AT TIME ZONE 'Asia/Kolkata' + (v_lead_time || ' days')::INTERVAL)::date;
    v_cost := COALESCE(v_product.cost_price, round(v_product.price * 0.75, 2));

    INSERT INTO public.orders (
      store_id,
      product_id,
      supplier_id,
      order_type,
      quantity,
      unit_cost,
      total_cost,
      expected_delivery_date,
      status,
      notes
    )
    VALUES (
      v_product.store_id,
      v_product.id,
      v_product.supplier_id,
      'purchase',
      v_final_qty,
      v_cost,
      v_final_qty * v_cost,
      v_delivery_date,
      'pending',
      'AI-sized PO with supplier lead time ' || v_lead_time || 'd'
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_purchase_orders(JSONB) TO authenticated, service_role, anon;
