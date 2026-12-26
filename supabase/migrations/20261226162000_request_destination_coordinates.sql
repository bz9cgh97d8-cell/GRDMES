BEGIN;

ALTER TABLE public.service_requests
  ADD COLUMN destination_latitude double precision,
  ADD COLUMN destination_longitude double precision,
  ADD CONSTRAINT service_requests_destination_latitude_check
    CHECK (
      destination_latitude IS NULL
      OR destination_latitude BETWEEN -90 AND 90
    ),
  ADD CONSTRAINT service_requests_destination_longitude_check
    CHECK (
      destination_longitude IS NULL
      OR destination_longitude BETWEEN -180 AND 180
    ),
  ADD CONSTRAINT service_requests_destination_position_pair_check
    CHECK (
      (destination_latitude IS NULL) = (destination_longitude IS NULL)
    );

DROP FUNCTION IF EXISTS public.create_tow_request(
  text, double precision, double precision, text, text, text, text, text, text,
  uuid, text, text
);

CREATE FUNCTION public.create_tow_request(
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
    pickup_district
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

REVOKE ALL ON FUNCTION public.create_tow_request(
  text, double precision, double precision, text, text, text, text, text, text,
  uuid, text, text, double precision, double precision
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_tow_request(
  text, double precision, double precision, text, text, text, text, text, text,
  uuid, text, text, double precision, double precision
) TO authenticated;

COMMIT;
