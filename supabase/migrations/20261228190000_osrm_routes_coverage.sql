BEGIN;

ALTER TABLE public.service_rates
  DROP CONSTRAINT IF EXISTS service_rates_currency_check;
ALTER TABLE public.service_rates
  ALTER COLUMN currency SET DEFAULT 'USD';
UPDATE public.service_rates
SET currency = 'USD'
WHERE currency = 'PAB';
ALTER TABLE public.service_rates
  ADD CONSTRAINT service_rates_currency_check CHECK (currency = 'USD');

INSERT INTO public.service_rates (
  service_type,
  province,
  district,
  price,
  currency,
  is_active,
  effective_from
)
SELECT 'tow', NULL, NULL, 45.00, 'USD', true, now()
WHERE NOT EXISTS (
  SELECT 1
  FROM public.service_rates
  WHERE service_type = 'tow'
    AND province IS NULL
    AND district IS NULL
    AND is_active
    AND effective_from <= now()
    AND (effective_until IS NULL OR effective_until > now())
);

UPDATE public.service_rates
SET is_active = false
WHERE service_type = 'tow'
  AND (province IS NOT NULL OR district IS NOT NULL)
  AND is_active;

CREATE TABLE public.service_coverage_zones (
  id text PRIMARY KEY CHECK (id = 'panama-city'),
  name text NOT NULL,
  coverage_geojson jsonb NOT NULL CHECK (
    jsonb_typeof(coverage_geojson) = 'object'
    AND coverage_geojson->>'type' = 'Polygon'
  ),
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.service_coverage_zones (
  id,
  name,
  coverage_geojson
)
VALUES (
  'panama-city',
  'Ciudad de Panamá y Panamá Oeste',
  '{"type":"Polygon","coordinates":[[[-79.5529019,8.9495435],[-79.5864225,9.0397521],[-79.5377479,9.1145961],[-79.3816691,9.0920363],[-79.4594951,9.0325593],[-79.5529019,8.9495435]]]}'
);

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS pickup_within_coverage boolean,
  ADD COLUMN IF NOT EXISTS destination_within_coverage boolean,
  ADD COLUMN IF NOT EXISTS requires_additional_quote boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quote_status text NOT NULL DEFAULT 'not_calculated'
    CHECK (quote_status IN (
      'not_calculated',
      'base_fixed',
      'quote_required',
      'membership_covered'
    )),
  ADD COLUMN IF NOT EXISTS quoted_base_amount numeric(10, 2)
    CHECK (quoted_base_amount IS NULL OR quoted_base_amount >= 0),
  ADD COLUMN IF NOT EXISTS quoted_total_amount numeric(10, 2)
    CHECK (quoted_total_amount IS NULL OR quoted_total_amount >= 0),
  ADD COLUMN IF NOT EXISTS quote_currency text NOT NULL DEFAULT 'USD'
    CHECK (quote_currency = 'USD');

CREATE TABLE public.service_request_routes (
  service_request_id uuid PRIMARY KEY
    REFERENCES public.service_requests(id) ON DELETE CASCADE,
  route_status text NOT NULL DEFAULT 'pending'
    CHECK (route_status IN ('pending', 'available', 'unavailable')),
  failure_reason text,
  operator_latitude double precision,
  operator_longitude double precision,
  operator_location_observed_at timestamptz,
  operator_to_pickup_distance_m integer
    CHECK (operator_to_pickup_distance_m IS NULL OR operator_to_pickup_distance_m >= 0),
  operator_to_pickup_duration_s integer
    CHECK (operator_to_pickup_duration_s IS NULL OR operator_to_pickup_duration_s >= 0),
  operator_to_pickup_route jsonb,
  pickup_to_destination_distance_m integer
    CHECK (pickup_to_destination_distance_m IS NULL OR pickup_to_destination_distance_m >= 0),
  pickup_to_destination_duration_s integer
    CHECK (pickup_to_destination_duration_s IS NULL OR pickup_to_destination_duration_s >= 0),
  pickup_to_destination_route jsonb,
  total_distance_m integer
    CHECK (total_distance_m IS NULL OR total_distance_m >= 0),
  total_duration_s integer
    CHECK (total_duration_s IS NULL OR total_duration_s >= 0),
  route_calculated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX service_request_routes_calculated_at_idx
  ON public.service_request_routes (route_calculated_at DESC);
CREATE TRIGGER service_request_routes_set_updated_at
  BEFORE UPDATE ON public.service_request_routes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.service_coverage_zones ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_coverage_zones_read_admin
  ON public.service_coverage_zones FOR SELECT TO authenticated
  USING (public.has_admin_access());
CREATE POLICY service_coverage_zones_manage_admin
  ON public.service_coverage_zones FOR ALL TO authenticated
  USING (public.has_admin_role(ARRAY['owner', 'admin', 'dispatcher']))
  WITH CHECK (public.has_admin_role(ARRAY['owner', 'admin', 'dispatcher']));
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.service_coverage_zones TO authenticated;

ALTER TABLE public.service_request_routes ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_request_routes_read_participant
  ON public.service_request_routes FOR SELECT TO authenticated
  USING (public.can_view_service_request(service_request_id));
GRANT SELECT ON public.service_request_routes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.service_request_routes TO service_role;

CREATE OR REPLACE FUNCTION public.point_in_coverage_polygon(
  p_latitude double precision,
  p_longitude double precision,
  p_polygon jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = ''
AS $function$
DECLARE
  ring jsonb := p_polygon->'coordinates'->0;
  vertex jsonb;
  previous_longitude double precision;
  previous_latitude double precision;
  current_longitude double precision;
  current_latitude double precision;
  inside boolean := false;
  crossing_longitude double precision;
BEGIN
  IF p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude NOT BETWEEN -180 AND 180
     OR p_polygon->>'type' IS DISTINCT FROM 'Polygon'
     OR jsonb_typeof(ring) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'La coordenada o el polígono de cobertura no es válido';
  END IF;
  IF jsonb_array_length(ring) < 4 THEN
    RAISE EXCEPTION 'El polígono de cobertura debe tener al menos tres vértices';
  END IF;

  FOR vertex IN SELECT value FROM jsonb_array_elements(ring)
  LOOP
    IF jsonb_typeof(vertex) IS DISTINCT FROM 'array'
       OR jsonb_array_length(vertex) < 2 THEN
      RAISE EXCEPTION 'El polígono de cobertura contiene un punto inválido';
    END IF;

    current_longitude := (vertex->>0)::double precision;
    current_latitude := (vertex->>1)::double precision;
    IF current_longitude IS NULL
       OR current_latitude IS NULL
       OR current_longitude NOT BETWEEN -180 AND 180
       OR current_latitude NOT BETWEEN -90 AND 90 THEN
      RAISE EXCEPTION 'El polígono de cobertura contiene una coordenada inválida';
    END IF;
  END LOOP;

  previous_longitude :=
    (ring->(jsonb_array_length(ring) - 1)->>0)::double precision;
  previous_latitude :=
    (ring->(jsonb_array_length(ring) - 1)->>1)::double precision;

  FOR vertex IN SELECT value FROM jsonb_array_elements(ring)
  LOOP
    current_longitude := (vertex->>0)::double precision;
    current_latitude := (vertex->>1)::double precision;
    IF abs(
         (p_longitude - previous_longitude)
           * (current_latitude - previous_latitude)
         - (p_latitude - previous_latitude)
           * (current_longitude - previous_longitude)
       ) < 0.000000001
       AND p_longitude BETWEEN least(previous_longitude, current_longitude)
                           AND greatest(previous_longitude, current_longitude)
       AND p_latitude BETWEEN least(previous_latitude, current_latitude)
                          AND greatest(previous_latitude, current_latitude) THEN
      RETURN true;
    END IF;

    IF (current_latitude > p_latitude)
       <> (previous_latitude > p_latitude) THEN
      crossing_longitude :=
        (previous_longitude - current_longitude)
          * (p_latitude - current_latitude)
          / (previous_latitude - current_latitude)
        + current_longitude;
      IF p_longitude < crossing_longitude THEN
        inside := NOT inside;
      END IF;
    END IF;

    previous_longitude := current_longitude;
    previous_latitude := current_latitude;
  END LOOP;

  RETURN inside;
END;
$function$;

UPDATE public.service_requests AS service_request
SET
  pickup_within_coverage = public.point_in_coverage_polygon(
    service_request.pickup_latitude,
    service_request.pickup_longitude,
    zone.coverage_geojson
  ),
  destination_within_coverage = public.point_in_coverage_polygon(
    service_request.destination_latitude,
    service_request.destination_longitude,
    zone.coverage_geojson
  ),
  requires_additional_quote =
    NOT public.point_in_coverage_polygon(
      service_request.pickup_latitude,
      service_request.pickup_longitude,
      zone.coverage_geojson
    )
    OR NOT public.point_in_coverage_polygon(
      service_request.destination_latitude,
      service_request.destination_longitude,
      zone.coverage_geojson
    ),
  quote_status = CASE
    WHEN NOT public.point_in_coverage_polygon(
      service_request.pickup_latitude,
      service_request.pickup_longitude,
      zone.coverage_geojson
    )
    OR NOT public.point_in_coverage_polygon(
      service_request.destination_latitude,
      service_request.destination_longitude,
      zone.coverage_geojson
    ) THEN 'quote_required'
    WHEN service_request.quoted_total_amount IS NOT NULL THEN 'base_fixed'
    WHEN service_request.membership_id IS NOT NULL THEN 'membership_covered'
    ELSE 'not_calculated'
  END
FROM public.service_coverage_zones AS zone
WHERE zone.id = 'panama-city'
  AND zone.is_active
  AND service_request.pickup_latitude IS NOT NULL
  AND service_request.pickup_longitude IS NOT NULL
  AND service_request.destination_latitude IS NOT NULL
  AND service_request.destination_longitude IS NOT NULL;

CREATE OR REPLACE FUNCTION public.calculate_tow_price(
  p_pickup_latitude double precision,
  p_pickup_longitude double precision,
  p_destination_latitude double precision,
  p_destination_longitude double precision,
  p_province text,
  p_district text
)
RETURNS TABLE (
  pickup_within_coverage boolean,
  destination_within_coverage boolean,
  requires_additional_quote boolean,
  base_amount numeric(10, 2),
  currency text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  coverage_polygon jsonb;
  selected_base_amount numeric(10, 2);
  selected_currency text;
BEGIN
  IF p_pickup_latitude IS NULL OR p_pickup_longitude IS NULL
     OR p_pickup_latitude NOT BETWEEN -90 AND 90
     OR p_pickup_longitude NOT BETWEEN -180 AND 180
     OR p_destination_latitude IS NULL OR p_destination_longitude IS NULL
     OR p_destination_latitude NOT BETWEEN -90 AND 90
     OR p_destination_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Selecciona coordenadas válidas para recogida y destino';
  END IF;

  SELECT zone.coverage_geojson
  INTO coverage_polygon
  FROM public.service_coverage_zones AS zone
  WHERE zone.id = 'panama-city'
    AND zone.is_active;

  IF coverage_polygon IS NULL THEN
    RAISE EXCEPTION 'No hay un polígono de cobertura activo configurado';
  END IF;

  pickup_within_coverage := public.point_in_coverage_polygon(
    p_pickup_latitude,
    p_pickup_longitude,
    coverage_polygon
  );
  destination_within_coverage := public.point_in_coverage_polygon(
    p_destination_latitude,
    p_destination_longitude,
    coverage_polygon
  );
  requires_additional_quote :=
    NOT pickup_within_coverage OR NOT destination_within_coverage;

  SELECT rate.price, rate.currency
  INTO selected_base_amount, selected_currency
  FROM public.service_rates AS rate
  WHERE rate.service_type = 'tow'
    AND rate.is_active
    AND rate.effective_from <= now()
    AND (rate.effective_until IS NULL OR rate.effective_until > now())
    AND rate.province IS NULL
    AND rate.district IS NULL
  ORDER BY rate.effective_from DESC
  LIMIT 1;

  base_amount := COALESCE(selected_base_amount, 45.00);
  currency := COALESCE(selected_currency, 'USD');
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.point_in_coverage_polygon(
  double precision, double precision, jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.point_in_coverage_polygon(
  double precision, double precision, jsonb
) TO authenticated;
REVOKE ALL ON FUNCTION public.calculate_tow_price(
  double precision, double precision, double precision, double precision,
  text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_tow_price(
  double precision, double precision, double precision, double precision,
  text, text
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
    p_pickup_longitude,
    p_destination_latitude,
    p_destination_longitude,
    p_pickup_province,
    p_pickup_district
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
    pickup_within_coverage,
    destination_within_coverage,
    requires_additional_quote,
    quote_status,
    quoted_base_amount,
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
    price_quote.pickup_within_coverage,
    price_quote.destination_within_coverage,
    price_quote.requires_additional_quote,
    CASE
      WHEN price_quote.requires_additional_quote THEN 'quote_required'
      WHEN p_membership_id IS NOT NULL THEN 'membership_covered'
      ELSE 'base_fixed'
    END,
    CASE WHEN p_membership_id IS NULL THEN price_quote.base_amount END,
    CASE
      WHEN p_membership_id IS NULL
        AND NOT price_quote.requires_additional_quote
      THEN price_quote.base_amount
    END,
    price_quote.currency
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

DROP FUNCTION IF EXISTS public.calculate_tow_price(
  double precision, double precision
);

COMMIT;
