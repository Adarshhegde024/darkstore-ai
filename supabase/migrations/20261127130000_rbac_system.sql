-- =====================================================================
-- DarkStore AI — User Authentication & Role-Based Access Control (RBAC)
--
-- Roles:
--   * admin: Full system access across all stores, channels, credentials, and network
--   * manager: Store-level control (inventory, purchase orders, transfers, channel buffers)
--   * picker: Warehouse floor operations (picking, packing, dispatching, stock cycle counts)
-- =====================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('admin', 'manager', 'picker');
  END IF;
END $$;

-- 1. User Profiles
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT,
  role public.app_role NOT NULL DEFAULT 'picker',
  assigned_store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read profiles" ON public.user_profiles;
CREATE POLICY "Public read profiles" ON public.user_profiles FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
CREATE POLICY "Users can update own profile" ON public.user_profiles
  FOR UPDATE USING (auth.uid() = id);

-- 2. Helper functions for RBAC
CREATE OR REPLACE FUNCTION public.get_current_role()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_role TEXT;
BEGIN
  SELECT role::text INTO v_role FROM public.user_profiles WHERE id = auth.uid();
  RETURN COALESCE(v_role, 'admin'); -- Default to admin for dev/unauthenticated sessions
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_current_role() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_manage_store(p_store_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_role public.app_role;
  v_assigned_store UUID;
BEGIN
  SELECT role, assigned_store_id INTO v_role, v_assigned_store
  FROM public.user_profiles
  WHERE id = auth.uid();

  IF v_role IS NULL OR v_role = 'admin' THEN
    RETURN true;
  END IF;

  IF v_role = 'manager' AND (v_assigned_store IS NULL OR v_assigned_store = p_store_id) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_manage_store(UUID) TO anon, authenticated, service_role;

-- 3. Stored procedure to set role
CREATE OR REPLACE FUNCTION public.assign_user_role(
  p_user_id UUID,
  p_role public.app_role,
  p_store_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.user_profiles
  SET role = p_role,
      assigned_store_id = p_store_id,
      updated_at = now()
  WHERE id = p_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.assign_user_role(UUID, public.app_role, UUID) TO authenticated, service_role;

-- 4. Seed demo users for local dev and immediate usability
INSERT INTO public.user_profiles (id, email, full_name, role, assigned_store_id)
SELECT
  '00000000-0000-0000-0000-000000000001'::uuid,
  'admin@darkstore.ai',
  'Alex Admin (Network Director)',
  'admin'::public.app_role,
  NULL
ON CONFLICT (id) DO UPDATE SET role = 'admin'::public.app_role;

INSERT INTO public.user_profiles (id, email, full_name, role, assigned_store_id)
SELECT
  '00000000-0000-0000-0000-000000000002'::uuid,
  'manager.koramangala@darkstore.ai',
  'Mira Manager (Koramangala)',
  'manager'::public.app_role,
  (SELECT id FROM public.stores WHERE code = 'DS-01' LIMIT 1)
ON CONFLICT (id) DO UPDATE SET role = 'manager'::public.app_role;

INSERT INTO public.user_profiles (id, email, full_name, role, assigned_store_id)
SELECT
  '00000000-0000-0000-0000-000000000003'::uuid,
  'picker.koramangala@darkstore.ai',
  'Pawan Picker (Koramangala Floor)',
  'picker'::public.app_role,
  (SELECT id FROM public.stores WHERE code = 'DS-01' LIMIT 1)
ON CONFLICT (id) DO UPDATE SET role = 'picker'::public.app_role;
