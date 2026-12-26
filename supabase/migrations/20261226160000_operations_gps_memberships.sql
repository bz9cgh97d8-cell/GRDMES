BEGIN;

ALTER TABLE public.operators
  ADD COLUMN current_latitude double precision,
  ADD COLUMN current_longitude double precision,
  ADD CONSTRAINT operators_current_latitude_check
    CHECK (current_latitude IS NULL OR current_latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT operators_current_longitude_check
    CHECK (current_longitude IS NULL OR current_longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT operators_current_position_pair_check
    CHECK ((current_latitude IS NULL) = (current_longitude IS NULL));

ALTER TABLE public.service_requests
  ADD COLUMN pickup_province text,
  ADD COLUMN pickup_district text,
  ADD CONSTRAINT service_requests_pickup_area_check
    CHECK (
      pickup_province IS NULL
      OR pickup_province IN ('Panamá', 'Panamá Oeste')
    ),
  ADD CONSTRAINT service_requests_pickup_district_check
    CHECK (
      pickup_district IS NULL
      OR pickup_district IN ('Panamá', 'Arraiján', 'La Chorrera')
    ),
  ADD CONSTRAINT service_requests_pickup_area_pair_check
    CHECK (
      (pickup_province IS NULL) = (pickup_district IS NULL)
      AND (
        pickup_province IS NULL
        OR (pickup_province = 'Panamá' AND pickup_district = 'Panamá')
        OR (
          pickup_province = 'Panamá Oeste'
          AND pickup_district IN ('Arraiján', 'La Chorrera')
        )
      )
    );

CREATE OR REPLACE FUNCTION public.has_admin_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false)
    AND (
      NOT EXISTS (SELECT 1 FROM public.admin_users)
      OR EXISTS (
        SELECT 1
        FROM public.admin_users
        WHERE id = auth.uid()
          AND is_active
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.has_admin_role(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false)
    AND (
      (
        NOT EXISTS (SELECT 1 FROM public.admin_users)
        AND p_roles && ARRAY['owner', 'admin']
      )
      OR EXISTS (
        SELECT 1
        FROM public.admin_users
        WHERE id = auth.uid()
          AND is_active
          AND role = ANY(p_roles)
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.has_admin_role(ARRAY['owner', 'admin']);
$function$;

CREATE OR REPLACE FUNCTION public.manage_admin_user(
  p_user_id uuid,
  p_role text,
  p_is_active boolean
)
RETURNS public.admin_users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  saved_user public.admin_users%ROWTYPE;
  active_owner_count bigint;
BEGIN
  IF p_role NOT IN (
    'owner',
    'admin',
    'dispatcher',
    'operator_manager',
    'finance',
    'viewer'
  ) THEN
    RAISE EXCEPTION 'El rol indicado no es válido';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'No existe una cuenta Auth con ese identificador';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_users) THEN
    IF auth.uid() IS NULL
       OR p_user_id <> auth.uid()
       OR p_role <> 'owner'
       OR NOT p_is_active
       OR NOT COALESCE(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false) THEN
      RAISE EXCEPTION 'La primera cuenta administrativa solo puede designarse a sí misma como propietaria';
    END IF;
  ELSIF NOT public.has_admin_role(ARRAY['owner']) THEN
    RAISE EXCEPTION 'Solo el propietario puede administrar usuarios y roles';
  END IF;
  IF NOT p_is_active AND p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'No puedes desactivar tu propia cuenta administrativa';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.admin_users
    WHERE id = p_user_id AND role = 'owner' AND is_active
  ) AND (p_role <> 'owner' OR NOT p_is_active) THEN
    SELECT count(*) INTO active_owner_count
    FROM public.admin_users
    WHERE role = 'owner' AND is_active AND id <> p_user_id;
    IF active_owner_count = 0 THEN
      RAISE EXCEPTION 'Debe permanecer al menos un propietario activo';
    END IF;
  END IF;

  INSERT INTO public.profiles (id, full_name)
  SELECT id, NULLIF(btrim(raw_user_meta_data ->> 'full_name'), '')
  FROM auth.users
  WHERE id = p_user_id
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.customers (id)
  VALUES (p_user_id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.admin_users (id, role, is_active)
  VALUES (p_user_id, p_role, p_is_active)
  ON CONFLICT (id) DO UPDATE
    SET role = EXCLUDED.role,
        is_active = EXCLUDED.is_active
  RETURNING * INTO saved_user;

  UPDATE auth.users
  SET raw_app_meta_data = CASE
    WHEN p_is_active THEN
      COALESCE(raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('role', 'admin', 'admin_role', p_role)
    ELSE
      COALESCE(raw_app_meta_data, '{}'::jsonb) - 'role' - 'admin_role'
  END
  WHERE id = p_user_id;

  RETURN saved_user;
END;
$function$;

DROP POLICY profiles_read_self_or_admin ON public.profiles;
CREATE POLICY profiles_read_self_or_admin
  ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR public.has_admin_access());
DROP POLICY profiles_update_self_or_admin ON public.profiles;
CREATE POLICY profiles_update_self_or_admin
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR public.has_admin_access())
  WITH CHECK (id = (SELECT auth.uid()) OR public.has_admin_access());

DROP POLICY customers_read_self_or_admin ON public.customers;
CREATE POLICY customers_read_self_or_admin
  ON public.customers FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR public.has_admin_access());

DROP POLICY admin_users_read_self_or_admin ON public.admin_users;
CREATE POLICY admin_users_read_self_or_admin
  ON public.admin_users FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR public.has_admin_role(ARRAY['owner'])
  );
DROP POLICY admin_users_manage_admin ON public.admin_users;
CREATE POLICY admin_users_manage_admin
  ON public.admin_users FOR ALL TO authenticated
  USING (public.has_admin_role(ARRAY['owner']))
  WITH CHECK (public.has_admin_role(ARRAY['owner']));

DROP POLICY operators_read_admin_or_self ON public.operators;
CREATE POLICY operators_read_admin_or_self
  ON public.operators FOR SELECT TO authenticated
  USING (public.has_admin_access() OR user_id = (SELECT auth.uid()));
DROP POLICY operators_manage_admin ON public.operators;
CREATE POLICY operators_manage_admin
  ON public.operators FOR ALL TO authenticated
  USING (public.has_admin_role(ARRAY['owner', 'admin', 'operator_manager']))
  WITH CHECK (public.has_admin_role(ARRAY['owner', 'admin', 'operator_manager']));

DROP POLICY operator_vehicles_read_admin_or_self ON public.operator_vehicles;
CREATE POLICY operator_vehicles_read_admin_or_self
  ON public.operator_vehicles FOR SELECT TO authenticated
  USING (
    public.has_admin_access()
    OR EXISTS (
      SELECT 1 FROM public.operators
      WHERE id = operator_id AND user_id = (SELECT auth.uid())
    )
  );
DROP POLICY operator_vehicles_manage_admin ON public.operator_vehicles;
CREATE POLICY operator_vehicles_manage_admin
  ON public.operator_vehicles FOR ALL TO authenticated
  USING (public.has_admin_role(ARRAY['owner', 'admin', 'operator_manager']))
  WITH CHECK (public.has_admin_role(ARRAY['owner', 'admin', 'operator_manager']));

DROP POLICY membership_plans_read_active ON public.membership_plans;
CREATE POLICY membership_plans_read_active
  ON public.membership_plans FOR SELECT TO anon, authenticated
  USING (is_active OR public.has_admin_access());
DROP POLICY membership_plans_manage_admin ON public.membership_plans;
CREATE POLICY membership_plans_manage_admin
  ON public.membership_plans FOR ALL TO authenticated
  USING (public.has_admin_role(ARRAY['owner', 'admin', 'finance']))
  WITH CHECK (public.has_admin_role(ARRAY['owner', 'admin', 'finance']));

DROP POLICY memberships_read_customer_or_admin ON public.memberships;
CREATE POLICY memberships_read_customer_or_admin
  ON public.memberships FOR SELECT TO authenticated
  USING (customer_id = (SELECT auth.uid()) OR public.has_admin_access());
DROP POLICY IF EXISTS memberships_manage_admin ON public.memberships;

DROP POLICY membership_usage_read_customer_or_admin ON public.membership_usage;
CREATE POLICY membership_usage_read_customer_or_admin
  ON public.membership_usage FOR SELECT TO authenticated
  USING (
    public.has_admin_access()
    OR EXISTS (
      SELECT 1 FROM public.memberships
      WHERE id = membership_id AND customer_id = (SELECT auth.uid())
    )
  );

DROP POLICY service_requests_read_participant ON public.service_requests;
CREATE POLICY service_requests_read_participant
  ON public.service_requests FOR SELECT TO authenticated
  USING (
    customer_id = (SELECT auth.uid())
    OR public.has_admin_access()
    OR public.is_assigned_operator(assigned_operator_id)
  );
DROP POLICY service_requests_update_admin_or_assigned_operator
  ON public.service_requests;
CREATE POLICY service_requests_update_admin_or_assigned_operator
  ON public.service_requests FOR UPDATE TO authenticated
  USING (
    public.has_admin_role(ARRAY['owner', 'admin', 'dispatcher'])
    OR public.is_assigned_operator(assigned_operator_id)
  )
  WITH CHECK (
    public.has_admin_role(ARRAY['owner', 'admin', 'dispatcher'])
    OR public.is_assigned_operator(assigned_operator_id)
  );

DROP POLICY service_tracking_read_authorized ON public.service_tracking;
CREATE POLICY service_tracking_read_authorized
  ON public.service_tracking FOR SELECT TO authenticated
  USING (
    observed_at >= now() - interval '5 minutes'
    AND (
      public.has_admin_access()
      OR public.can_view_service_tracking(service_request_id)
    )
  );
DROP POLICY service_tracking_create_admin_or_assigned_operator
  ON public.service_tracking;
CREATE POLICY service_tracking_create_admin_or_assigned_operator
  ON public.service_tracking FOR INSERT TO authenticated
  WITH CHECK (
    public.has_admin_role(ARRAY['owner', 'admin'])
    OR (
      public.is_assigned_operator(operator_id)
      AND EXISTS (
        SELECT 1 FROM public.service_requests
        WHERE id = service_request_id
          AND assigned_operator_id = operator_id
      )
    )
  );

DROP POLICY service_history_read_participant ON public.service_history;
CREATE POLICY service_history_read_participant
  ON public.service_history FOR SELECT TO authenticated
  USING (
    public.has_admin_access()
    OR public.can_view_service_request(service_request_id)
  );

DROP POLICY payments_read_customer_or_admin ON public.payments;
CREATE POLICY payments_read_customer_or_admin
  ON public.payments FOR SELECT TO authenticated
  USING (
    customer_id = (SELECT auth.uid())
    OR public.has_admin_role(ARRAY['owner', 'admin', 'finance'])
  );
DROP POLICY IF EXISTS payments_manage_admin ON public.payments;

DROP POLICY service_rates_read_active ON public.service_rates;
CREATE POLICY service_rates_read_active
  ON public.service_rates FOR SELECT TO anon, authenticated
  USING (
    (
      is_active
      AND effective_from <= now()
      AND (effective_until IS NULL OR effective_until > now())
    )
    OR public.has_admin_access()
  );
DROP POLICY service_rates_manage_admin ON public.service_rates;
CREATE POLICY service_rates_manage_admin
  ON public.service_rates FOR ALL TO authenticated
  USING (public.has_admin_role(ARRAY['owner', 'admin', 'finance']))
  WITH CHECK (public.has_admin_role(ARRAY['owner', 'admin', 'finance']));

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
        OR public.has_admin_access()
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
        OR public.has_admin_access()
        OR public.is_assigned_operator(assigned_operator_id)
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_admin_access() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_admin_role(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.manage_admin_user(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.has_admin_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_admin_access() TO anon;
GRANT EXECUTE ON FUNCTION public.has_admin_role(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_admin_user(uuid, text, boolean)
  TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.admin_users FROM authenticated;
GRANT SELECT ON public.admin_users TO authenticated;

CREATE OR REPLACE FUNCTION public.create_tow_request(
  p_customer_phone text,
  p_pickup_latitude double precision,
  p_pickup_longitude double precision,
  p_pickup_address text DEFAULT NULL,
  p_destination_address text DEFAULT NULL,
  p_vehicle_make text DEFAULT NULL,
  p_vehicle_model text DEFAULT NULL,
  p_vehicle_plate text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_membership_id uuid DEFAULT NULL,
  p_pickup_province text DEFAULT NULL,
  p_pickup_district text DEFAULT NULL
)
RETURNS SETOF public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  created_request public.service_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para solicitar una grúa';
  END IF;
  IF p_customer_phone IS NULL
     OR char_length(btrim(p_customer_phone)) NOT BETWEEN 7 AND 30 THEN
    RAISE EXCEPTION 'Ingresa un teléfono válido';
  END IF;
  IF p_pickup_latitude IS NULL OR p_pickup_longitude IS NULL
     OR p_pickup_latitude NOT BETWEEN -90 AND 90
     OR p_pickup_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Selecciona una ubicación válida en el mapa';
  END IF;
  IF p_notes IS NOT NULL AND char_length(p_notes) > 2000 THEN
    RAISE EXCEPTION 'Las observaciones superan el máximo permitido';
  END IF;
  IF p_pickup_province IS NULL
     OR p_pickup_district IS NULL
     OR p_pickup_province NOT IN ('Panamá', 'Panamá Oeste')
     OR p_pickup_district NOT IN ('Panamá', 'Arraiján', 'La Chorrera')
     OR NOT (
       (p_pickup_province = 'Panamá' AND p_pickup_district = 'Panamá')
       OR (
         p_pickup_province = 'Panamá Oeste'
         AND p_pickup_district IN ('Arraiján', 'La Chorrera')
       )
     ) THEN
    RAISE EXCEPTION 'Selecciona una provincia y distrito válidos';
  END IF;

  INSERT INTO public.service_requests (
    customer_id,
    customer_phone,
    pickup_latitude,
    pickup_longitude,
    pickup_address,
    destination_address,
    vehicle_make,
    vehicle_model,
    vehicle_plate,
    notes,
    pickup_province,
    pickup_district
  )
  VALUES (
    auth.uid(),
    btrim(p_customer_phone),
    p_pickup_latitude,
    p_pickup_longitude,
    NULLIF(btrim(p_pickup_address), ''),
    NULLIF(btrim(p_destination_address), ''),
    NULLIF(btrim(p_vehicle_make), ''),
    NULLIF(btrim(p_vehicle_model), ''),
    NULLIF(btrim(p_vehicle_plate), ''),
    NULLIF(btrim(p_notes), ''),
    p_pickup_province,
    p_pickup_district
  )
  RETURNING * INTO created_request;

  IF p_membership_id IS NOT NULL THEN
    PERFORM public.consume_membership_assistance(
      p_membership_id,
      created_request.id
    );
    SELECT * INTO created_request
    FROM public.service_requests
    WHERE id = created_request.id;
  END IF;

  RETURN NEXT created_request;
  RETURN;
END;
$function$;

CREATE OR REPLACE FUNCTION public.assign_service_request(
  p_service_request_id uuid,
  p_operator_id uuid
)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  selected_operator public.operators%ROWTYPE;
  selected_request public.service_requests%ROWTYPE;
  previous_operator_id uuid;
BEGIN
  IF NOT public.has_admin_role(ARRAY['owner', 'admin', 'dispatcher']) THEN
    RAISE EXCEPTION 'Se requiere permiso administrativo para asignar servicios';
  END IF;

  SELECT * INTO selected_request
  FROM public.service_requests
  WHERE id = p_service_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la solicitud indicada';
  END IF;
  IF selected_request.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'No se puede asignar una solicitud cerrada';
  END IF;
  IF selected_request.assigned_operator_id IS NOT NULL
     AND selected_request.assigned_operator_id <> p_operator_id THEN
    RAISE EXCEPTION 'Retira la asignación actual antes de elegir otro operador';
  END IF;

  SELECT * INTO selected_operator
  FROM public.operators
  WHERE id = p_operator_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe el operador indicado';
  END IF;
  IF selected_operator.availability <> 'available'
     OR selected_operator.last_seen_at IS NULL
     OR selected_operator.last_seen_at < now() - interval '2 minutes'
     OR selected_operator.current_latitude IS NULL
     OR selected_operator.current_longitude IS NULL THEN
    RAISE EXCEPTION 'El operador no está disponible con GPS actualizado';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.operator_vehicles
    WHERE operator_id = selected_operator.id
      AND vehicle_type = 'tow_truck'
  ) THEN
    RAISE EXCEPTION 'El operador no tiene una grúa registrada';
  END IF;

  UPDATE public.operators
  SET availability = 'busy'
  WHERE id = selected_operator.id;

  UPDATE public.service_requests
  SET assigned_operator_id = selected_operator.id,
      status = 'operator_assigned',
      cancellation_reason = NULL,
      completed_at = NULL
  WHERE id = selected_request.id
  RETURNING * INTO selected_request;

  RETURN selected_request;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_service_request_status(
  p_service_request_id uuid,
  p_status text,
  p_cancellation_reason text DEFAULT NULL
)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  selected_request public.service_requests%ROWTYPE;
  next_status boolean;
  previous_operator_id uuid;
BEGIN
  IF NOT public.has_admin_role(ARRAY['owner', 'admin', 'dispatcher']) THEN
    RAISE EXCEPTION 'Se requiere permiso administrativo para cambiar estados';
  END IF;
  IF p_status NOT IN (
    'received',
    'pending_assignment',
    'operator_assigned',
    'operator_en_route',
    'operator_on_site',
    'completed',
    'cancelled'
  ) THEN
    RAISE EXCEPTION 'El estado indicado no es válido';
  END IF;
  IF p_status = 'cancelled'
     AND char_length(btrim(COALESCE(p_cancellation_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Indica el motivo de cancelación';
  END IF;
  IF p_cancellation_reason IS NOT NULL
     AND char_length(p_cancellation_reason) > 500 THEN
    RAISE EXCEPTION 'El motivo de cancelación supera el máximo permitido';
  END IF;

  SELECT * INTO selected_request
  FROM public.service_requests
  WHERE id = p_service_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la solicitud indicada';
  END IF;
  IF selected_request.status IN ('completed', 'cancelled')
     AND selected_request.status <> p_status THEN
    RAISE EXCEPTION 'La solicitud ya está cerrada';
  END IF;
  IF p_status IN ('operator_assigned', 'operator_en_route', 'operator_on_site')
     AND selected_request.assigned_operator_id IS NULL THEN
    RAISE EXCEPTION 'Asigna un operador antes de avanzar este estado';
  END IF;

  next_status := CASE selected_request.status
    WHEN 'received' THEN p_status IN ('received', 'pending_assignment', 'operator_assigned', 'cancelled')
    WHEN 'pending_assignment' THEN p_status IN ('pending_assignment', 'operator_assigned', 'cancelled')
    WHEN 'operator_assigned' THEN p_status IN ('operator_assigned', 'operator_en_route', 'operator_on_site', 'pending_assignment', 'cancelled')
    WHEN 'operator_en_route' THEN p_status IN ('operator_en_route', 'operator_on_site', 'completed', 'cancelled')
    WHEN 'operator_on_site' THEN p_status IN ('operator_on_site', 'completed', 'cancelled')
    WHEN 'completed' THEN p_status = 'completed'
    WHEN 'cancelled' THEN p_status = 'cancelled'
    ELSE false
  END;
  IF NOT next_status THEN
    RAISE EXCEPTION 'No se permite cambiar de % a %',
      selected_request.status, p_status;
  END IF;

  previous_operator_id := selected_request.assigned_operator_id;
  UPDATE public.service_requests
  SET status = p_status,
      assigned_operator_id = CASE
        WHEN p_status = 'pending_assignment' THEN NULL
        ELSE assigned_operator_id
      END,
      cancellation_reason = CASE
        WHEN p_status = 'cancelled' THEN btrim(p_cancellation_reason)
        ELSE NULL
      END,
      completed_at = CASE
        WHEN p_status = 'completed' THEN COALESCE(completed_at, now())
        ELSE completed_at
      END
  WHERE id = p_service_request_id
  RETURNING * INTO selected_request;

  IF p_status IN ('completed', 'cancelled', 'pending_assignment')
     AND previous_operator_id IS NOT NULL THEN
    UPDATE public.operators AS operator
    SET availability = CASE
      WHEN operator.availability <> 'busy' THEN operator.availability
      WHEN EXISTS (
        SELECT 1
        FROM public.service_requests AS other_request
        WHERE other_request.assigned_operator_id = operator.id
          AND other_request.id <> selected_request.id
          AND other_request.status IN (
            'operator_assigned',
            'operator_en_route',
            'operator_on_site'
          )
      ) THEN 'busy'
      WHEN operator.last_seen_at >= now() - interval '2 minutes'
           AND operator.current_latitude IS NOT NULL
        THEN 'available'
      ELSE 'offline'
    END
    WHERE operator.id = previous_operator_id;
  END IF;

  RETURN selected_request;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_operator_availability(p_status text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  operator_record public.operators%ROWTYPE;
BEGIN
  IF p_status NOT IN ('available', 'offline', 'out_of_service') THEN
    RAISE EXCEPTION 'Estado de operador no válido';
  END IF;

  SELECT * INTO operator_record
  FROM public.operators
  WHERE user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta cuenta no está vinculada a un operador';
  END IF;
  IF p_status = 'available'
     AND (
       operator_record.last_seen_at IS NULL
       OR operator_record.last_seen_at < now() - interval '2 minutes'
       OR operator_record.current_latitude IS NULL
       OR operator_record.current_longitude IS NULL
     ) THEN
    RAISE EXCEPTION 'Comparte tu ubicación GPS antes de estar disponible';
  END IF;
  IF p_status = 'available'
     AND EXISTS (
       SELECT 1 FROM public.service_requests
       WHERE assigned_operator_id = operator_record.id
         AND status IN ('operator_assigned', 'operator_en_route', 'operator_on_site')
     ) THEN
    RAISE EXCEPTION 'Tienes un servicio activo asignado';
  END IF;

  UPDATE public.operators
  SET availability = p_status
  WHERE id = operator_record.id;
  RETURN p_status;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_operator_location(
  p_latitude double precision,
  p_longitude double precision
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  operator_record public.operators%ROWTYPE;
  recorded_at timestamptz := now();
BEGIN
  IF p_latitude IS NULL OR p_longitude IS NULL
     OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordenadas GPS no válidas';
  END IF;

  SELECT * INTO operator_record
  FROM public.operators
  WHERE user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta cuenta no está vinculada a un operador';
  END IF;

  UPDATE public.operators
  SET current_latitude = p_latitude,
      current_longitude = p_longitude,
      last_seen_at = recorded_at
  WHERE id = operator_record.id;

  INSERT INTO public.service_tracking (
    service_request_id,
    operator_id,
    latitude,
    longitude,
    observed_at
  )
  SELECT id, operator_record.id, p_latitude, p_longitude, recorded_at
  FROM public.service_requests
  WHERE assigned_operator_id = operator_record.id
    AND status IN ('operator_assigned', 'operator_en_route', 'operator_on_site');

  RETURN recorded_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_admin_income_total()
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.has_admin_role(ARRAY['owner', 'admin', 'finance']) THEN
    RAISE EXCEPTION 'Se requiere permiso administrativo para consultar ingresos';
  END IF;
  RETURN COALESCE(
    (SELECT sum(amount) FROM public.payments WHERE status = 'approved'),
    0
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_admin_income_since(p_since timestamptz)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.has_admin_role(ARRAY['owner', 'admin', 'finance']) THEN
    RAISE EXCEPTION 'Se requiere permiso administrativo para consultar ingresos';
  END IF;
  RETURN COALESCE(
    (
      SELECT sum(amount)
      FROM public.payments
      WHERE status = 'approved'
        AND created_at >= p_since
    ),
    0
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_tow_request(
  text, double precision, double precision, text, text, text, text, text, text,
  uuid, text, text
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_service_request(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_service_request_status(uuid, text, text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_operator_availability(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_operator_location(
  double precision, double precision
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_admin_income_total() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_admin_income_since(timestamptz) FROM PUBLIC;

REVOKE UPDATE (assigned_operator_id, status, cancellation_reason, completed_at)
  ON public.service_requests FROM authenticated;
REVOKE INSERT ON public.service_tracking FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.memberships FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.payments FROM authenticated;
REVOKE UPDATE (current_latitude, current_longitude, last_seen_at)
  ON public.operators FROM authenticated;
GRANT EXECUTE ON FUNCTION public.create_tow_request(
  text, double precision, double precision, text, text, text, text, text, text,
  uuid, text, text
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_service_request(uuid, uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_service_request_status(uuid, text, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_operator_availability(text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_operator_location(
  double precision, double precision
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_income_total() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_income_since(timestamptz)
  TO authenticated;

DO $block$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'service_requests'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.service_requests;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'operators'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.operators;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'service_tracking'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.service_tracking;
    END IF;
  END IF;
END;
$block$;

COMMIT;
