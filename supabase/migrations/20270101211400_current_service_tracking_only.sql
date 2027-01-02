BEGIN;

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

  DELETE FROM public.service_tracking AS tracking
  USING public.service_requests AS request
  WHERE tracking.service_request_id = request.id
    AND request.assigned_operator_id = operator_record.id
    AND request.status IN (
      'operator_assigned',
      'accepted',
      'picked_up',
      'delivered',
      'operator_en_route',
      'operator_on_site'
    );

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

CREATE OR REPLACE FUNCTION public.clear_closed_service_tracking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status IN ('completed', 'finalized', 'cancelled')
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    DELETE FROM public.service_tracking
    WHERE service_request_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.clear_closed_service_tracking() FROM PUBLIC;

DROP TRIGGER IF EXISTS service_requests_clear_closed_tracking
  ON public.service_requests;
CREATE TRIGGER service_requests_clear_closed_tracking
  AFTER UPDATE OF status ON public.service_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_closed_service_tracking();

DELETE FROM public.service_tracking AS tracking
USING public.service_requests AS request
WHERE tracking.service_request_id = request.id
  AND request.status IN ('completed', 'finalized', 'cancelled');

COMMIT;
