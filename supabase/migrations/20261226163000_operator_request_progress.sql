BEGIN;

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz;

ALTER TABLE public.service_requests
  DROP CONSTRAINT IF EXISTS service_requests_status_check;

ALTER TABLE public.service_requests
  ADD CONSTRAINT service_requests_status_check
  CHECK (
    status IN (
      'received',
      'pending_assignment',
      'operator_assigned',
      'accepted',
      'picked_up',
      'delivered',
      'finalized',
      'operator_en_route',
      'operator_on_site',
      'completed',
      'cancelled'
    )
  );

ALTER TABLE public.service_history
  DROP CONSTRAINT IF EXISTS service_history_new_status_check;

ALTER TABLE public.service_history
  ADD CONSTRAINT service_history_new_status_check
  CHECK (
    new_status IN (
      'received',
      'pending_assignment',
      'operator_assigned',
      'accepted',
      'picked_up',
      'delivered',
      'finalized',
      'operator_en_route',
      'operator_on_site',
      'completed',
      'cancelled'
    )
  );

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

  IF request_status IN ('completed', 'finalized', 'cancelled') THEN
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
        'accepted',
        'picked_up',
        'delivered',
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
  IF selected_request.status IN ('completed', 'finalized', 'cancelled') THEN
    RAISE EXCEPTION 'No se puede asignar una solicitud cerrada';
  END IF;
  IF selected_request.status IN ('accepted', 'picked_up', 'delivered') THEN
    RAISE EXCEPTION 'No se puede reasignar una asistencia ya aceptada';
  END IF;
  IF selected_request.status NOT IN (
    'received',
    'pending_assignment',
    'operator_assigned'
  ) THEN
    RAISE EXCEPTION 'No se puede asignar una asistencia en esta etapa';
  END IF;
  IF selected_request.assigned_operator_id IS NOT NULL
     AND selected_request.assigned_operator_id <> p_operator_id THEN
    RAISE EXCEPTION 'Retira la asignación actual antes de elegir otro operador';
  END IF;
  IF selected_request.status = 'operator_assigned'
     AND selected_request.assigned_operator_id = p_operator_id THEN
    RETURN selected_request;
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
      accepted_by = NULL,
      accepted_at = NULL,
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
  IF p_status NOT IN ('pending_assignment', 'cancelled') THEN
    RAISE EXCEPTION 'Los estados de la asistencia deben actualizarlos el operador';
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

  next_status := CASE selected_request.status
    WHEN 'received' THEN p_status IN ('pending_assignment', 'cancelled')
    WHEN 'pending_assignment' THEN p_status IN ('pending_assignment', 'cancelled')
    WHEN 'operator_assigned' THEN p_status IN ('pending_assignment', 'cancelled')
    WHEN 'accepted' THEN p_status = 'cancelled'
    WHEN 'picked_up' THEN p_status = 'cancelled'
    WHEN 'delivered' THEN p_status = 'cancelled'
    WHEN 'operator_en_route' THEN p_status = 'cancelled'
    WHEN 'operator_on_site' THEN p_status = 'cancelled'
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
      END
  WHERE id = p_service_request_id
  RETURNING * INTO selected_request;

  IF p_status IN ('cancelled', 'pending_assignment')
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
            'accepted',
            'picked_up',
            'delivered',
            'operator_en_route',
            'operator_on_site'
          )
      ) THEN 'busy'
      WHEN operator.last_seen_at >= now() - interval '2 minutes'
           AND operator.current_latitude IS NOT NULL
           AND operator.current_longitude IS NOT NULL
        THEN 'available'
      ELSE 'offline'
    END
    WHERE operator.id = previous_operator_id;
  END IF;

  RETURN selected_request;
END;
$function$;

CREATE OR REPLACE FUNCTION public.operator_update_service_request_status(
  p_service_request_id uuid,
  p_status text
)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  selected_request public.service_requests%ROWTYPE;
  operator_record public.operators%ROWTYPE;
  next_status boolean;
BEGIN
  IF p_status NOT IN ('accepted', 'picked_up', 'delivered', 'finalized') THEN
    RAISE EXCEPTION 'El estado solicitado no es válido';
  END IF;

  SELECT * INTO selected_request
  FROM public.service_requests
  WHERE id = p_service_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la solicitud indicada';
  END IF;

  SELECT * INTO operator_record
  FROM public.operators
  WHERE user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta cuenta no está vinculada a un operador';
  END IF;
  IF selected_request.assigned_operator_id IS DISTINCT FROM operator_record.id THEN
    RAISE EXCEPTION 'Solo el operador asignado puede actualizar esta asistencia';
  END IF;

  IF selected_request.status = p_status THEN
    RETURN selected_request;
  END IF;

  next_status := CASE selected_request.status
    WHEN 'operator_assigned' THEN p_status = 'accepted'
    WHEN 'accepted' THEN p_status = 'picked_up'
    WHEN 'picked_up' THEN p_status = 'delivered'
    WHEN 'delivered' THEN p_status = 'finalized'
    WHEN 'operator_en_route' THEN p_status = 'picked_up'
    WHEN 'operator_on_site' THEN p_status = 'picked_up'
    ELSE false
  END;
  IF NOT next_status THEN
    RAISE EXCEPTION 'No se permite cambiar de % a %',
      selected_request.status, p_status;
  END IF;

  UPDATE public.service_requests
  SET status = p_status,
      accepted_by = CASE
        WHEN p_status = 'accepted' THEN auth.uid()
        ELSE accepted_by
      END,
      accepted_at = CASE
        WHEN p_status = 'accepted' THEN COALESCE(accepted_at, now())
        ELSE accepted_at
      END,
      completed_at = CASE
        WHEN p_status = 'finalized' THEN COALESCE(completed_at, now())
        ELSE completed_at
      END
  WHERE id = p_service_request_id
  RETURNING * INTO selected_request;

  IF p_status = 'finalized' THEN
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
            'accepted',
            'picked_up',
            'delivered',
            'operator_en_route',
            'operator_on_site'
          )
      ) THEN 'busy'
      WHEN operator.last_seen_at >= now() - interval '2 minutes'
           AND operator.current_latitude IS NOT NULL
           AND operator.current_longitude IS NOT NULL
        THEN 'available'
      ELSE 'offline'
    END
    WHERE operator.id = operator_record.id;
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
         AND status IN (
           'operator_assigned',
           'accepted',
           'picked_up',
           'delivered',
           'operator_en_route',
           'operator_on_site'
         )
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
    AND status IN (
      'operator_assigned',
      'accepted',
      'picked_up',
      'delivered',
      'operator_en_route',
      'operator_on_site'
    );

  RETURN recorded_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.operator_update_service_request_status(uuid, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.operator_update_service_request_status(uuid, text)
  TO authenticated;

COMMIT;
