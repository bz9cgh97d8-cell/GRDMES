BEGIN;

CREATE SEQUENCE public.service_request_number_seq START WITH 1;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(
    auth.jwt() -> 'app_metadata' ->> 'role' = 'admin',
    false
  );
$function$;

CREATE OR REPLACE FUNCTION public.generate_service_request_number()
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT 'RCS-' || CASE
    WHEN char_length(number_value::text) < 8
      THEN lpad(number_value::text, 8, '0')
    ELSE number_value::text
  END
  FROM (
    SELECT nextval('public.service_request_number_seq'::regclass) AS number_value
  ) AS next_number;
$function$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  full_name text CHECK (
    full_name IS NULL OR (char_length(full_name) <= 100 AND btrim(full_name) <> '')
  ),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 30),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.customers (
  id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.admin_users (
  id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (
    role IN ('owner', 'admin', 'dispatcher', 'operator_manager', 'finance', 'viewer')
  ),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users (id) ON DELETE SET NULL,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120),
  identification_number text NOT NULL UNIQUE,
  phone text NOT NULL CHECK (char_length(btrim(phone)) BETWEEN 7 AND 30),
  email text,
  province text NOT NULL,
  district text,
  coverage_area text,
  availability text NOT NULL DEFAULT 'offline' CHECK (
    availability IN ('available', 'busy', 'offline', 'out_of_service')
  ),
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.operator_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES public.operators (id) ON DELETE CASCADE,
  vehicle_type text NOT NULL DEFAULT 'tow_truck' CHECK (vehicle_type = 'tow_truck'),
  make text,
  model text,
  plate text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.membership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  price numeric(10, 2) NOT NULL CHECK (price >= 0),
  duration_days integer NOT NULL CHECK (duration_days > 0),
  included_tows integer NOT NULL CHECK (included_tows >= 0),
  conditions text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.membership_plans (id) ON DELETE RESTRICT,
  purchased_at timestamptz NOT NULL DEFAULT now(),
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'active', 'expired', 'cancelled')
  ),
  assists_included integer NOT NULL CHECK (assists_included >= 0),
  assists_available integer NOT NULL CHECK (assists_available >= 0),
  assists_used integer NOT NULL DEFAULT 0 CHECK (assists_used >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > starts_at),
  CHECK (assists_available + assists_used <= assists_included)
);

CREATE TABLE public.service_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_type text NOT NULL DEFAULT 'tow' CHECK (service_type = 'tow'),
  province text,
  district text,
  price numeric(10, 2) NOT NULL CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'PAB' CHECK (currency = 'PAB'),
  is_active boolean NOT NULL DEFAULT false,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);

CREATE TABLE public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number text NOT NULL UNIQUE
    DEFAULT public.generate_service_request_number(),
  customer_id uuid NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  membership_id uuid REFERENCES public.memberships (id) ON DELETE SET NULL,
  service_type text NOT NULL DEFAULT 'tow' CHECK (service_type = 'tow'),
  vehicle_make text,
  vehicle_model text,
  vehicle_plate text,
  customer_phone text NOT NULL CHECK (char_length(btrim(customer_phone)) BETWEEN 7 AND 30),
  pickup_latitude double precision,
  pickup_longitude double precision,
  pickup_address text,
  destination_address text,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  status text NOT NULL DEFAULT 'received' CHECK (
    status IN (
      'received',
      'pending_assignment',
      'operator_assigned',
      'operator_en_route',
      'operator_on_site',
      'completed',
      'cancelled'
    )
  ),
  assigned_operator_id uuid REFERENCES public.operators (id) ON DELETE SET NULL,
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK ((pickup_latitude IS NULL) = (pickup_longitude IS NULL)),
  CHECK (pickup_latitude IS NULL OR pickup_latitude BETWEEN -90 AND 90),
  CHECK (pickup_longitude IS NULL OR pickup_longitude BETWEEN -180 AND 180)
);

CREATE TABLE public.service_tracking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id uuid NOT NULL
    REFERENCES public.service_requests (id) ON DELETE CASCADE,
  operator_id uuid NOT NULL REFERENCES public.operators (id) ON DELETE RESTRICT,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  observed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.service_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id uuid NOT NULL
    REFERENCES public.service_requests (id) ON DELETE CASCADE,
  changed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  previous_status text,
  new_status text NOT NULL CHECK (
    new_status IN (
      'received',
      'pending_assignment',
      'operator_assigned',
      'operator_en_route',
      'operator_on_site',
      'completed',
      'cancelled'
    )
  ),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.membership_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES public.memberships (id) ON DELETE RESTRICT,
  service_request_id uuid NOT NULL UNIQUE
    REFERENCES public.service_requests (id) ON DELETE RESTRICT,
  assists_used integer NOT NULL DEFAULT 1 CHECK (assists_used > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  membership_id uuid REFERENCES public.memberships (id) ON DELETE RESTRICT,
  service_request_id uuid REFERENCES public.service_requests (id) ON DELETE RESTRICT,
  amount numeric(10, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'PAB' CHECK (currency = 'PAB'),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'approved', 'rejected')
  ),
  provider text,
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (membership_id IS NOT NULL OR service_request_id IS NOT NULL)
);

CREATE INDEX operators_availability_area_idx
  ON public.operators (availability, province, district);
CREATE INDEX operator_vehicles_operator_idx
  ON public.operator_vehicles (operator_id);
CREATE INDEX memberships_customer_status_expiration_idx
  ON public.memberships (customer_id, status, expires_at DESC);
CREATE INDEX service_rates_area_active_idx
  ON public.service_rates (province, district, is_active);
CREATE INDEX service_requests_customer_created_idx
  ON public.service_requests (customer_id, created_at DESC);
CREATE INDEX service_requests_status_created_idx
  ON public.service_requests (status, created_at DESC);
CREATE INDEX service_requests_operator_status_idx
  ON public.service_requests (assigned_operator_id, status);
CREATE INDEX service_tracking_request_observed_idx
  ON public.service_tracking (service_request_id, observed_at DESC);
CREATE INDEX service_history_request_created_idx
  ON public.service_history (service_request_id, created_at DESC);
CREATE INDEX membership_usage_membership_created_idx
  ON public.membership_usage (membership_id, created_at DESC);
CREATE INDEX payments_customer_created_idx
  ON public.payments (customer_id, created_at DESC);
CREATE INDEX payments_status_created_idx
  ON public.payments (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER operators_set_updated_at
  BEFORE UPDATE ON public.operators
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER membership_plans_set_updated_at
  BEFORE UPDATE ON public.membership_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER memberships_set_updated_at
  BEFORE UPDATE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER service_rates_set_updated_at
  BEFORE UPDATE ON public.service_rates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER service_requests_set_updated_at
  BEFORE UPDATE ON public.service_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER payments_set_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (
    NEW.id,
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.customers (id)
  VALUES (NEW.id)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

INSERT INTO public.profiles (id, full_name)
SELECT id, NULLIF(btrim(raw_user_meta_data ->> 'full_name'), '')
FROM auth.users
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.customers (id)
SELECT id FROM auth.users
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.log_service_request_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.service_history (
      service_request_id,
      changed_by,
      new_status
    )
    VALUES (NEW.id, auth.uid(), NEW.status);
  ELSIF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.cancellation_reason IS DISTINCT FROM OLD.cancellation_reason THEN
    INSERT INTO public.service_history (
      service_request_id,
      changed_by,
      previous_status,
      new_status,
      reason
    )
    VALUES (
      NEW.id,
      auth.uid(),
      OLD.status,
      NEW.status,
      NEW.cancellation_reason
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER service_requests_log_status
  AFTER INSERT OR UPDATE OF status, cancellation_reason ON public.service_requests
  FOR EACH ROW EXECUTE FUNCTION public.log_service_request_status();

CREATE OR REPLACE FUNCTION public.consume_membership_assistance(
  p_membership_id uuid,
  p_service_request_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  request_customer_id uuid;
  linked_membership_id uuid;
  request_status text;
BEGIN
  SELECT customer_id, membership_id, status
  INTO request_customer_id, linked_membership_id, request_status
  FROM public.service_requests
  WHERE id = p_service_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la solicitud indicada';
  END IF;

  IF request_customer_id <> auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'No tienes permiso para usar esta membresía';
  END IF;

  IF request_status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'No se puede usar una membresía en una solicitud cerrada';
  END IF;

  IF linked_membership_id = p_membership_id
     AND EXISTS (
       SELECT 1
       FROM public.membership_usage
       WHERE service_request_id = p_service_request_id
         AND membership_id = p_membership_id
     ) THEN
    RETURN false;
  END IF;

  IF linked_membership_id IS NOT NULL THEN
    RAISE EXCEPTION 'La solicitud ya está asociada a una membresía';
  END IF;

  UPDATE public.memberships
  SET assists_available = assists_available - 1,
      assists_used = assists_used + 1
  WHERE id = p_membership_id
    AND customer_id = request_customer_id
    AND status = 'active'
    AND starts_at <= now()
    AND expires_at > now()
    AND assists_available > 0;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La membresía no está vigente o no tiene asistencias disponibles';
  END IF;

  UPDATE public.service_requests
  SET membership_id = p_membership_id
  WHERE id = p_service_request_id;

  INSERT INTO public.membership_usage (membership_id, service_request_id)
  VALUES (p_membership_id, p_service_request_id);

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_assigned_operator(p_operator_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.operators
    WHERE id = p_operator_id
      AND user_id = auth.uid()
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_view_service_request(p_service_request_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.service_requests
    WHERE id = p_service_request_id
      AND (
        customer_id = auth.uid()
        OR public.is_admin()
        OR public.is_assigned_operator(assigned_operator_id)
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_view_service_tracking(
  p_service_request_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.service_requests
    WHERE id = p_service_request_id
      AND assigned_operator_id IS NOT NULL
      AND status IN (
        'operator_assigned',
        'operator_en_route',
        'operator_on_site'
      )
      AND (
        customer_id = auth.uid()
        OR public.is_admin()
        OR public.is_assigned_operator(assigned_operator_id)
      )
  );
$function$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_tracking ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_read_self_or_admin
  ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_admin());
CREATE POLICY profiles_update_self_or_admin
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_admin())
  WITH CHECK (id = (SELECT auth.uid()) OR public.is_admin());

CREATE POLICY customers_read_self_or_admin
  ON public.customers FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_admin());

CREATE POLICY admin_users_read_self_or_admin
  ON public.admin_users FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_admin());
CREATE POLICY admin_users_manage_admin
  ON public.admin_users FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY operators_read_admin_or_self
  ON public.operators FOR SELECT TO authenticated
  USING (public.is_admin() OR user_id = (SELECT auth.uid()));
CREATE POLICY operators_manage_admin
  ON public.operators FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY operator_vehicles_read_admin_or_self
  ON public.operator_vehicles FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.operators
      WHERE id = operator_id AND user_id = (SELECT auth.uid())
    )
  );
CREATE POLICY operator_vehicles_manage_admin
  ON public.operator_vehicles FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY membership_plans_read_active
  ON public.membership_plans FOR SELECT TO anon, authenticated
  USING (is_active OR public.is_admin());
CREATE POLICY membership_plans_manage_admin
  ON public.membership_plans FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY memberships_read_customer_or_admin
  ON public.memberships FOR SELECT TO authenticated
  USING (customer_id = (SELECT auth.uid()) OR public.is_admin());
CREATE POLICY membership_usage_read_customer_or_admin
  ON public.membership_usage FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.memberships
      WHERE id = membership_id AND customer_id = (SELECT auth.uid())
    )
  );

CREATE POLICY service_requests_read_participant
  ON public.service_requests FOR SELECT TO authenticated
  USING (
    customer_id = (SELECT auth.uid())
    OR public.is_admin()
    OR public.is_assigned_operator(assigned_operator_id)
  );
CREATE POLICY service_requests_update_admin_or_assigned_operator
  ON public.service_requests FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR public.is_assigned_operator(assigned_operator_id)
  )
  WITH CHECK (
    public.is_admin()
    OR public.is_assigned_operator(assigned_operator_id)
  );

CREATE POLICY service_tracking_read_authorized
  ON public.service_tracking FOR SELECT TO authenticated
  USING (
    observed_at >= now() - interval '5 minutes'
    AND (
      public.is_admin()
      OR public.can_view_service_tracking(service_request_id)
    )
  );
CREATE POLICY service_tracking_create_admin_or_assigned_operator
  ON public.service_tracking FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      public.is_assigned_operator(operator_id)
      AND EXISTS (
        SELECT 1 FROM public.service_requests
        WHERE id = service_request_id
          AND assigned_operator_id = operator_id
      )
    )
  );

CREATE POLICY service_history_read_participant
  ON public.service_history FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR public.can_view_service_request(service_request_id)
  );

CREATE POLICY payments_read_customer_or_admin
  ON public.payments FOR SELECT TO authenticated
  USING (customer_id = (SELECT auth.uid()) OR public.is_admin());
CREATE POLICY service_rates_read_active
  ON public.service_rates FOR SELECT TO anon, authenticated
  USING (
    is_active
    AND effective_from <= now()
    AND (effective_until IS NULL OR effective_until > now())
    OR public.is_admin()
  );
CREATE POLICY service_rates_manage_admin
  ON public.service_rates FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.generate_service_request_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_membership_assistance(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_assigned_operator(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_service_request(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_service_tracking(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_service_request_status() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC;

REVOKE ALL ON SEQUENCE public.service_request_number_seq FROM anon, authenticated;
REVOKE ALL ON TABLE
  public.profiles,
  public.customers,
  public.admin_users,
  public.operators,
  public.operator_vehicles,
  public.membership_plans,
  public.memberships,
  public.membership_usage,
  public.service_requests,
  public.service_tracking,
  public.service_history,
  public.payments,
  public.service_rates
FROM anon, authenticated;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_service_request_number() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_assigned_operator(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_service_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_service_tracking(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_updated_at() TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_service_request_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_auth_user() TO supabase_auth_admin;

GRANT SELECT, UPDATE (full_name, phone) ON public.profiles TO authenticated;
GRANT SELECT ON public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.operators TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.operator_vehicles TO authenticated;
GRANT SELECT ON public.membership_plans TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.membership_plans TO authenticated;
GRANT SELECT ON public.memberships TO authenticated;
GRANT SELECT ON public.membership_usage TO authenticated;
GRANT SELECT ON public.service_requests TO authenticated;
GRANT SELECT ON public.service_tracking TO authenticated;
GRANT SELECT ON public.service_history TO authenticated;
GRANT SELECT ON public.payments TO authenticated;
GRANT SELECT ON public.service_rates TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.service_rates TO authenticated;

COMMIT;
