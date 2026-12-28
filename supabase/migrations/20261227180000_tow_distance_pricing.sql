BEGIN;

ALTER TABLE public.service_requests
  ADD COLUMN pickup_within_base_zone boolean,
  ADD COLUMN quoted_base_amount numeric(10, 2)
    CHECK (quoted_base_amount IS NULL OR quoted_base_amount >= 0),
  ADD COLUMN extra_distance_km integer
    CHECK (extra_distance_km IS NULL OR extra_distance_km >= 0),
  ADD COLUMN distance_surcharge_amount numeric(10, 2)
    CHECK (
      distance_surcharge_amount IS NULL
      OR distance_surcharge_amount >= 0
    ),
  ADD COLUMN quoted_total_amount numeric(10, 2)
    CHECK (quoted_total_amount IS NULL OR quoted_total_amount >= 0),
  ADD COLUMN quote_currency text NOT NULL DEFAULT 'USD'
    CHECK (quote_currency = 'USD');

CREATE OR REPLACE FUNCTION public.calculate_tow_price(
  p_pickup_latitude double precision,
  p_pickup_longitude double precision
)
RETURNS TABLE (
  within_base_zone boolean,
  extra_distance_km integer,
  base_amount numeric(10, 2),
  distance_surcharge numeric(10, 2),
  total_amount numeric(10, 2)
)
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $function$
DECLARE
  boundary_distance_m double precision;
  crossing_count integer;
BEGIN
  IF p_pickup_latitude IS NULL OR p_pickup_longitude IS NULL
     OR p_pickup_latitude NOT BETWEEN -90 AND 90
     OR p_pickup_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Selecciona una ubicación válida para calcular la tarifa';
  END IF;

  WITH boundary_points AS (
    SELECT *
    FROM (VALUES
      -- OSM reference vertices in perimeter order, including Balboa in Ancon.
      (1, -79.5529019::double precision, 8.9495435::double precision),
      (2, -79.5864225::double precision, 9.0397521::double precision),
      (3, -79.5377479::double precision, 9.1145961::double precision),
      (4, -79.3816691::double precision, 9.0920363::double precision),
      (5, -79.4594951::double precision, 9.0325593::double precision)
    ) AS point(position, longitude, latitude)
  ),
  boundary_edges AS (
    SELECT
      point.longitude AS a_longitude,
      point.latitude AS a_latitude,
      next_point.longitude AS b_longitude,
      next_point.latitude AS b_latitude
    FROM boundary_points AS point
    JOIN boundary_points AS next_point
      ON next_point.position = CASE
        WHEN point.position = 5 THEN 1
        ELSE point.position + 1
      END
  ),
  edge_metrics AS (
    SELECT
      CASE
        WHEN
          (edge.a_latitude > p_pickup_latitude)
            <> (edge.b_latitude > p_pickup_latitude)
          AND edge.a_latitude <> edge.b_latitude
          AND p_pickup_longitude <
            (edge.b_longitude - edge.a_longitude)
              * (p_pickup_latitude - edge.a_latitude)
              / (edge.b_latitude - edge.a_latitude)
              + edge.a_longitude
        THEN 1
        ELSE 0
      END AS ray_crossing,
      sqrt(
        power(
          (
            p_pickup_longitude - edge.a_longitude
              + projection.fraction
                * (edge.a_longitude - edge.b_longitude)
          ) * 111195 * cos(radians(p_pickup_latitude)),
          2
        )
        + power(
          (
            p_pickup_latitude - edge.a_latitude
              + projection.fraction
                * (edge.a_latitude - edge.b_latitude)
          ) * 111195,
          2
        )
      ) AS distance_m
    FROM boundary_edges AS edge
    CROSS JOIN LATERAL (
      SELECT greatest(
        0::double precision,
        least(
          1::double precision,
          (
            (p_pickup_longitude - edge.a_longitude)
              * (edge.b_longitude - edge.a_longitude)
            * power(cos(radians(p_pickup_latitude)), 2)
            + (p_pickup_latitude - edge.a_latitude)
              * (edge.b_latitude - edge.a_latitude)
          )
          / nullif(
            power(
              (edge.b_longitude - edge.a_longitude)
                * cos(radians(p_pickup_latitude)),
              2
            )
            + power(edge.b_latitude - edge.a_latitude, 2),
            0
          )
        )
      ) AS fraction
    ) AS projection
  )
  SELECT
    min(edge_metrics.distance_m),
    sum(edge_metrics.ray_crossing)
  INTO boundary_distance_m, crossing_count
  FROM edge_metrics;

  within_base_zone := boundary_distance_m <= 1 OR mod(crossing_count, 2) = 1;
  extra_distance_km := CASE
    WHEN within_base_zone THEN 0
    ELSE ceil(boundary_distance_m / 1000)::integer
  END;
  base_amount := 45.00;
  distance_surcharge := extra_distance_km * 1.50;
  total_amount := base_amount + distance_surcharge;

  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.calculate_tow_price(
  double precision, double precision
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_tow_price(
  double precision, double precision
) TO authenticated;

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
  price_quote record;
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

  SELECT *
  INTO price_quote
  FROM public.calculate_tow_price(
    p_pickup_latitude,
    p_pickup_longitude
  );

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
    status,
    pickup_within_base_zone,
    quoted_base_amount,
    extra_distance_km,
    distance_surcharge_amount,
    quoted_total_amount,
    quote_currency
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
    END,
    price_quote.within_base_zone,
    CASE WHEN p_membership_id IS NULL THEN price_quote.base_amount END,
    CASE WHEN p_membership_id IS NULL THEN price_quote.extra_distance_km END,
    CASE WHEN p_membership_id IS NULL THEN price_quote.distance_surcharge END,
    CASE WHEN p_membership_id IS NULL THEN price_quote.total_amount END,
    'USD'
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
