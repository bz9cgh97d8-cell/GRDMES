import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  getOsrmDrivingRoute,
  OsrmRoutingError,
  type OsrmCoordinate,
  type OsrmDrivingRoute,
} from '../_shared/osrm.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const activeStatuses = new Set([
  'operator_assigned',
  'accepted',
  'picked_up',
  'delivered',
  'operator_en_route',
  'operator_on_site',
])
const routeCacheMs = 30_000

type RouteRow = {
  route_status: string
  failure_reason: string | null
  operator_latitude: number | null
  operator_longitude: number | null
  operator_location_observed_at: string | null
  operator_to_pickup_distance_m: number | null
  operator_to_pickup_duration_s: number | null
  operator_to_pickup_route: OsrmDrivingRoute['geometry'] | null
  pickup_to_destination_distance_m: number | null
  pickup_to_destination_duration_s: number | null
  pickup_to_destination_route: OsrmDrivingRoute['geometry'] | null
  total_distance_m: number | null
  total_duration_s: number | null
  route_calculated_at: string | null
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isCoordinate(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  )
}

function unavailable(reason: string) {
  return { status: 'unavailable', reason }
}

function toResponse(
  route: RouteRow,
  request: {
    pickup_latitude: number
    pickup_longitude: number
    destination_latitude: number
    destination_longitude: number
  },
) {
  if (
    route.route_status !== 'available' ||
    !route.operator_to_pickup_route ||
    !route.pickup_to_destination_route ||
    route.operator_to_pickup_distance_m === null ||
    route.operator_to_pickup_duration_s === null ||
    route.pickup_to_destination_distance_m === null ||
    route.pickup_to_destination_duration_s === null ||
    route.total_distance_m === null ||
    route.total_duration_s === null ||
    !route.operator_location_observed_at ||
    !route.route_calculated_at ||
    route.operator_latitude === null ||
    route.operator_longitude === null
  ) {
    return unavailable(route.failure_reason || 'routing_provider_error')
  }

  return {
    status: 'available',
    provider: 'OSRM',
    legs: {
      operatorToPickup: {
        distanceMeters: route.operator_to_pickup_distance_m,
        durationSeconds: route.operator_to_pickup_duration_s,
        geometry: route.operator_to_pickup_route,
      },
      pickupToDestination: {
        distanceMeters: route.pickup_to_destination_distance_m,
        durationSeconds: route.pickup_to_destination_duration_s,
        geometry: route.pickup_to_destination_route,
      },
    },
    totalDistanceMeters: route.total_distance_m,
    totalDurationSeconds: route.total_duration_s,
    operatorCoordinates: [route.operator_longitude, route.operator_latitude],
    pickupCoordinates: [request.pickup_longitude, request.pickup_latitude],
    destinationCoordinates: [
      request.destination_longitude,
      request.destination_latitude,
    ],
    operatorLocationObservedAt: route.operator_location_observed_at,
    calculatedAt: route.route_calculated_at,
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Método no permitido' }, 405)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Debes iniciar sesión para consultar la ruta' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error('Falta la configuración de Supabase para operator-eta')
    return jsonResponse({ error: 'El servicio de rutas no está configurado' }, 500)
  }

  let requestId: unknown
  try {
    const body = await request.json()
    requestId = body?.requestId
  } catch {
    return jsonResponse({ error: 'La solicitud no contiene JSON válido' }, 400)
  }

  if (
    typeof requestId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      requestId,
    )
  ) {
    return jsonResponse({ error: 'El identificador de solicitud no es válido' }, 400)
  }

  const participantClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } =
    await participantClient.auth.getUser()
  if (authError || !authData.user) {
    return jsonResponse({ error: 'La sesión ya no es válida' }, 401)
  }

  const { data: serviceRequest, error: requestError } = await participantClient
    .from('service_requests')
    .select(
      'id, assigned_operator_id, pickup_latitude, pickup_longitude, destination_latitude, destination_longitude, status',
    )
    .eq('id', requestId)
    .maybeSingle()

  if (requestError) {
    console.error('No se pudo consultar la solicitud para calcular su ruta')
    return jsonResponse({ error: 'No se pudo consultar la solicitud' }, 500)
  }
  if (!serviceRequest) {
    return jsonResponse({ error: 'No tienes acceso a esta solicitud' }, 403)
  }
  if (!serviceRequest.assigned_operator_id) {
    return jsonResponse(unavailable('operator_not_assigned'))
  }
  if (!activeStatuses.has(serviceRequest.status)) {
    return jsonResponse(unavailable('service_not_active'))
  }
  if (
    !isCoordinate(
      serviceRequest.pickup_latitude,
      serviceRequest.pickup_longitude,
    )
  ) {
    return jsonResponse(unavailable('pickup_location_missing'))
  }
  if (
    !isCoordinate(
      serviceRequest.destination_latitude,
      serviceRequest.destination_longitude,
    )
  ) {
    return jsonResponse(unavailable('destination_location_missing'))
  }

  const { data: latestLocation, error: locationError } =
    await participantClient
      .from('service_tracking')
      .select('latitude, longitude, observed_at')
      .eq('service_request_id', serviceRequest.id)
      .order('observed_at', { ascending: false })
      .limit(1)
      .maybeSingle()

  if (locationError) {
    console.error('No se pudo consultar la ubicación autorizada del operador')
    return jsonResponse({ error: 'No se pudo consultar la ubicación del operador' }, 500)
  }
  if (!latestLocation) {
    return jsonResponse(unavailable('operator_location_missing'))
  }

  const locationAgeMs =
    Date.now() - new Date(latestLocation.observed_at).getTime()
  if (
    !Number.isFinite(locationAgeMs) ||
    locationAgeMs < 0 ||
    locationAgeMs > 120_000
  ) {
    return jsonResponse(unavailable('operator_location_stale'))
  }
  if (!isCoordinate(latestLocation.latitude, latestLocation.longitude)) {
    return jsonResponse(unavailable('operator_location_invalid'))
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: cachedRoute, error: cachedRouteError } = await adminClient
    .from('service_request_routes')
    .select('*')
    .eq('service_request_id', serviceRequest.id)
    .maybeSingle()
  if (cachedRouteError) {
    console.error('No se pudo consultar la ruta guardada')
    return jsonResponse({ error: 'No se pudo consultar la ruta guardada' }, 500)
  }

  const routeAgeMs = cachedRoute?.route_calculated_at
    ? Date.now() - new Date(cachedRoute.route_calculated_at).getTime()
    : Number.POSITIVE_INFINITY
  if (
    cachedRoute?.operator_location_observed_at === latestLocation.observed_at &&
    routeAgeMs >= 0 &&
    routeAgeMs < routeCacheMs
  ) {
    return jsonResponse(toResponse(cachedRoute as RouteRow, serviceRequest))
  }

  const operatorCoordinates: OsrmCoordinate = {
    latitude: latestLocation.latitude,
    longitude: latestLocation.longitude,
  }
  const pickupCoordinates: OsrmCoordinate = {
    latitude: serviceRequest.pickup_latitude,
    longitude: serviceRequest.pickup_longitude,
  }
  const destinationCoordinates: OsrmCoordinate = {
    latitude: serviceRequest.destination_latitude,
    longitude: serviceRequest.destination_longitude,
  }

  let operatorToPickup: OsrmDrivingRoute
  let pickupToDestination: OsrmDrivingRoute
  try {
    ;[operatorToPickup, pickupToDestination] = await Promise.all([
      getOsrmDrivingRoute(operatorCoordinates, pickupCoordinates),
      getOsrmDrivingRoute(pickupCoordinates, destinationCoordinates),
    ])
  } catch (routeError) {
    const reason =
      routeError instanceof OsrmRoutingError
        ? routeError.reason
        : 'routing_provider_error'
    console.error(
      'OSRM no pudo calcular los dos tramos',
      routeError instanceof Error ? routeError.message : 'Error desconocido',
    )
    const failedAt = new Date().toISOString()
    const { error: saveError } = await adminClient
      .from('service_request_routes')
      .upsert(
        {
          service_request_id: serviceRequest.id,
          route_status: 'unavailable',
          failure_reason: reason,
          operator_latitude: latestLocation.latitude,
          operator_longitude: latestLocation.longitude,
          operator_location_observed_at: latestLocation.observed_at,
          operator_to_pickup_distance_m: null,
          operator_to_pickup_duration_s: null,
          operator_to_pickup_route: null,
          pickup_to_destination_distance_m: null,
          pickup_to_destination_duration_s: null,
          pickup_to_destination_route: null,
          total_distance_m: null,
          total_duration_s: null,
          route_calculated_at: failedAt,
        },
        { onConflict: 'service_request_id' },
      )
    if (saveError) {
      console.error('No se pudo guardar el fallo de cálculo OSRM')
      return jsonResponse({ error: 'No se pudo guardar el resultado de la ruta' }, 500)
    }
    return jsonResponse(unavailable(reason))
  }

  const calculatedAt = new Date().toISOString()
  const routeValues = {
    service_request_id: serviceRequest.id,
    route_status: 'available',
    failure_reason: null,
    operator_latitude: latestLocation.latitude,
    operator_longitude: latestLocation.longitude,
    operator_location_observed_at: latestLocation.observed_at,
    operator_to_pickup_distance_m: operatorToPickup.distanceMeters,
    operator_to_pickup_duration_s: operatorToPickup.durationSeconds,
    operator_to_pickup_route: operatorToPickup.geometry,
    pickup_to_destination_distance_m: pickupToDestination.distanceMeters,
    pickup_to_destination_duration_s: pickupToDestination.durationSeconds,
    pickup_to_destination_route: pickupToDestination.geometry,
    total_distance_m:
      operatorToPickup.distanceMeters + pickupToDestination.distanceMeters,
    total_duration_s:
      operatorToPickup.durationSeconds + pickupToDestination.durationSeconds,
    route_calculated_at: calculatedAt,
  }
  const { data: savedRoute, error: saveError } = await adminClient
    .from('service_request_routes')
    .upsert(routeValues, { onConflict: 'service_request_id' })
    .select('*')
    .single()
  if (saveError || !savedRoute) {
    console.error('No se pudo guardar la ruta calculada en Supabase')
    return jsonResponse({ error: 'No se pudo guardar el resultado de la ruta' }, 500)
  }

  return jsonResponse(toResponse(savedRoute as RouteRow, serviceRequest))
})
