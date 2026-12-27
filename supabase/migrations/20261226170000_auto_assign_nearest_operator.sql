BEGIN;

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
  p_pickup_district text DEFAULT NULL,
  p_destination_latitude double precision DEFAULT NULL,
  p_destination_longitude double precision DEFAULT NULL
)
RETURNS SETOF public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  created_request public.service_requests%ROWTYPE;
  selected_operator_id uuid;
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
    RAISE EXCEPTION 'Selecciona una ubicación válida para la recogida';
  END IF;
  IF p_destination_latitude IS NULL OR p_destination_longitude IS NULL
     OR p_destination_latitude NOT BETWEEN -90 AND 90
     OR p_destination_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Selecciona una ubicación válida para el destino';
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

  SELECT operator.id
  INTO selected_operator_id
  FROM public.operators AS operator
  WHERE operator.availability = 'available'
    AND operator.last_seen_at >= now() - interval '2 minutes'
    AND operator.last_seen_at <= now()
    AND operator.current_latitude IS NOT NULL
    AND operator.current_longitude IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.operator_vehicles AS vehicle
      WHERE vehicle.operator_id = operator.id
        AND vehicle.vehicle_type = 'tow_truck'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.service_requests AS active_request
      WHERE active_request.assigned_operator_id = operator.id
        AND active_request.status IN (
          'operator_assigned',
          'accepted',
          'picked_up',
          'delivered',
          'operator_en_route',
          'operator_on_site'
        )
    )
  ORDER BY 2 * 6371000 * asin(sqrt(least(
    1::double precision,
    power(sin(radians(operator.current_latitude - p_pickup_latitude) / 2), 2)
      + cos(radians(p_pickup_latitude))
        * cos(radians(operator.current_latitude))
        * power(sin(radians(operator.current_longitude - p_pickup_longitude) / 2), 2)
  )))
  LIMIT 1
  FOR UPDATE OF operator SKIP LOCKED;

  IF selected_operator_id IS NOT NULL THEN
    UPDATE public.operators
    SET availability = 'busy'
    WHERE id = selected_operator_id;
  END IF;

  INSERT INTO public.service_requests (
    customer_id,
    customer_phone,
    pickup_latitude,
    pickup_longitude,
    destination_latitude,
    destination_longitude,
    pickup_address,
    destination_address,
    vehicle_make,
    vehicle_model,
    vehicle_plate,
    notes,
    pickup_province,
    pickup_district,
    assigned_operator_id,
    status
  )
  VALUES (
    auth.uid(),
    btrim(p_customer_phone),
    p_pickup_latitude,
    p_pickup_longitude,
    p_destination_latitude,
    p_destination_longitude,
    NULLIF(btrim(p_pickup_address), ''),
    NULLIF(btrim(p_destination_address), ''),
    NULLIF(btrim(p_vehicle_make), ''),
    NULLIF(btrim(p_vehicle_model), ''),
    NULLIF(btrim(p_vehicle_plate), ''),
    NULLIF(btrim(p_notes), ''),
    p_pickup_province,
    p_pickup_district,
    selected_operator_id,
    CASE
      WHEN selected_operator_id IS NULL THEN 'pending_assignment'
      ELSE 'operator_assigned'
    END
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

COMMIT;
