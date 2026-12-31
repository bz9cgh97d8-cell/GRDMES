BEGIN;

ALTER TABLE public.operators
  ADD COLUMN last_location_at timestamptz,
  ADD COLUMN last_heartbeat_at timestamptz,
  ADD COLUMN gps_active boolean NOT NULL DEFAULT false;

UPDATE public.operators
SET last_location_at = last_seen_at,
    last_heartbeat_at = last_seen_at,
    gps_active =
      availability IN ('available', 'busy')
      AND last_seen_at >= statement_timestamp() - interval '2 minutes'
      AND current_latitude IS NOT NULL
      AND current_longitude IS NOT NULL
WHERE last_seen_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_operator_location_fix(
  p_latitude double precision,
  p_longitude double precision,
  p_observed_at timestamptz
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  operator_record public.operators%ROWTYPE;
  recorded_at timestamptz := statement_timestamp();
BEGIN
  IF p_latitude IS NULL OR p_longitude IS NULL
     OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordenadas GPS no válidas';
  END IF;

  IF p_observed_at IS NULL
     OR p_observed_at > recorded_at + interval '10 seconds'
     OR p_observed_at < recorded_at - interval '60 seconds' THEN
    RAISE EXCEPTION 'La lectura GPS no es reciente o tiene una hora inválida';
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
      last_seen_at = recorded_at,
      last_location_at = p_observed_at,
      last_heartbeat_at = recorded_at,
      gps_active = true
  WHERE id = operator_record.id;

  INSERT INTO public.service_tracking (
    service_request_id,
    operator_id,
    latitude,
    longitude,
    observed_at
  )
  SELECT id, operator_record.id, p_latitude, p_longitude, p_observed_at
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

CREATE OR REPLACE FUNCTION public.record_operator_location(
  p_latitude double precision,
  p_longitude double precision
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RETURN public.record_operator_location_fix(
    p_latitude,
    p_longitude,
    statement_timestamp()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_operator_heartbeat(
  p_gps_active boolean
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  operator_record public.operators%ROWTYPE;
  recorded_at timestamptz := statement_timestamp();
BEGIN
  IF p_gps_active IS NULL THEN
    RAISE EXCEPTION 'El estado GPS debe ser explícito';
  END IF;

  SELECT * INTO operator_record
  FROM public.operators
  WHERE user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esta cuenta no está vinculada a un operador';
  END IF;

  UPDATE public.operators
  SET last_heartbeat_at = recorded_at,
      gps_active = p_gps_active
  WHERE id = operator_record.id;

  RETURN recorded_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_operator_location_fix(
  double precision, double precision, timestamptz
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_operator_heartbeat(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_operator_location_fix(
  double precision, double precision, timestamptz
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_operator_heartbeat(boolean)
  TO authenticated;

COMMIT;
