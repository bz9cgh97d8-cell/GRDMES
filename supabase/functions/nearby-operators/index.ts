import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const gpsMaxAgeMs = 120_000
const maxOperatorsToEstimate = 5
const activeStatuses = [
  'operator_assigned',
  'accepted',
  'picked_up',
  'delivered',
  'operator_en_route',
  'operator_on_site',
]

type Candidate = {
  id: string
  current_latitude: number
  current_longitude: number
  last_seen_at: string
}

type RouteEstimate = {
  distanceKm: number
  distanceType: 'road' | 'straight_line'
  etaMinutes: number | null
  travelTimeSeconds: number | null
  trafficDelaySeconds: number | null
  estimatedArrivalAt: string | null
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCoordinatePair(latitude: unknown, longitude: unknown) {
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

function distanceMeters(
  firstLatitude: number,
  firstLongitude: number,
  secondLatitude: number,
  secondLongitude: number,
) {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180
  const latitudeDelta = toRadians(secondLatitude - firstLatitude)
  const longitudeDelta = toRadians(secondLongitude - firstLongitude)
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(firstLatitude)) *
      Math.cos(toRadians(secondLatitude)) *
      Math.sin(longitudeDelta / 2) ** 2

  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
}

async function calculateRoute(
  operator: Candidate,
  pickupLatitude: number,
  pickupLongitude: number,
  routingApiKey: string,
): Promise<RouteEstimate | null> {
  const routeCoordinates = [
    `${operator.current_latitude},${operator.current_longitude}`,
    `${pickupLatitude},${pickupLongitude}`,
  ].join(':')
  const routeUrl = new URL(
    `https://api.tomtom.com/routing/1/calculateRoute/${routeCoordinates}/json`,
  )
  routeUrl.searchParams.set('traffic', 'true')
  routeUrl.searchParams.set('routeType', 'fastest')
  routeUrl.searchParams.set('departAt', 'now')
  routeUrl.searchParams.set('computeTravelTimeFor', 'all')
  routeUrl.searchParams.set('key', routingApiKey)

  try {
    const response = await fetch(routeUrl, {
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      console.error('El proveedor de rutas rechazó una consulta', response.status)
      return null
    }

    const routeData = await response.json()
    const summary = routeData.routes?.[0]?.summary
    const distance = summary?.lengthInMeters
    const travelTime = summary?.travelTimeInSeconds
    const trafficDelay = summary?.trafficDelayInSeconds

    if (
      typeof distance !== 'number' ||
      typeof travelTime !== 'number' ||
      !Number.isFinite(distance) ||
      !Number.isFinite(travelTime) ||
      distance <= 0 ||
      travelTime <= 0
    ) {
      return null
    }

    return {
      distanceKm: Math.round((distance / 1000) * 10) / 10,
      distanceType: 'road',
      etaMinutes: Math.max(1, Math.ceil(travelTime / 60)),
      travelTimeSeconds: travelTime,
      trafficDelaySeconds:
        typeof trafficDelay === 'number' &&
        Number.isFinite(trafficDelay) &&
        trafficDelay >= 0
          ? trafficDelay
          : null,
      estimatedArrivalAt: new Date(Date.now() + travelTime * 1000).toISOString(),
    }
  } catch (error) {
    console.error(
      'Falló una consulta de ruta y tráfico',
      error instanceof Error ? error.message : 'Error desconocido',
    )
    return null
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
    return jsonResponse({ error: 'Debes iniciar sesión para consultar unidades' }, 401)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'La solicitud no contiene JSON válido' }, 400)
  }
  const latitude = isRecord(body) ? body.latitude : null
  const longitude = isRecord(body) ? body.longitude : null
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !isCoordinatePair(latitude, longitude)
  ) {
    return jsonResponse({ error: 'La ubicación de recogida no es válida' }, 400)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error('Falta la configuración requerida para nearby-operators')
    return jsonResponse({ error: 'El servicio de unidades cercanas no está configurado' }, 500)
  }

  const customerClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await customerClient.auth.getUser()
  if (authError || !authData.user) {
    return jsonResponse({ error: 'La sesión ya no es válida' }, 401)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const gpsCutoff = new Date(Date.now() - gpsMaxAgeMs).toISOString()
  const [operatorsResult, activeRequestsResult] = await Promise.all([
    adminClient
      .from('operators')
      .select(
        'id, current_latitude, current_longitude, last_seen_at, operator_vehicles!inner(vehicle_type)',
      )
      .eq('availability', 'available')
      .eq('operator_vehicles.vehicle_type', 'tow_truck')
      .gte('last_seen_at', gpsCutoff)
      .not('current_latitude', 'is', null)
      .not('current_longitude', 'is', null)
      .limit(1000),
    adminClient
      .from('service_requests')
      .select('assigned_operator_id')
      .in('status', activeStatuses)
      .not('assigned_operator_id', 'is', null),
  ])

  if (operatorsResult.error || activeRequestsResult.error) {
    console.error('No se pudieron consultar las unidades disponibles')
    return jsonResponse({ error: 'No se pudieron consultar las unidades disponibles' }, 500)
  }

  const busyOperatorIds = new Set(
    activeRequestsResult.data.map((serviceRequest) => serviceRequest.assigned_operator_id),
  )
  const eligibleOperators = (operatorsResult.data as Candidate[])
    .filter((operator) => {
      const lastSeen = new Date(operator.last_seen_at).getTime()
      return (
        Number.isFinite(lastSeen) &&
        Date.now() - lastSeen >= 0 &&
        Date.now() - lastSeen <= gpsMaxAgeMs
      )
    })
    .filter((operator) => !busyOperatorIds.has(operator.id))
    .sort(
      (first, second) =>
        distanceMeters(
          latitude,
          longitude,
          first.current_latitude,
          first.current_longitude,
        ) -
        distanceMeters(
          latitude,
          longitude,
          second.current_latitude,
          second.current_longitude,
        ),
    )

  const availableOperatorsCount = eligibleOperators.length
  const candidates = eligibleOperators.slice(0, maxOperatorsToEstimate)
  if (availableOperatorsCount === 0) {
    return jsonResponse({
      status: 'empty',
      availableOperatorsCount: 0,
      estimates: [],
      computedAt: new Date().toISOString(),
    })
  }

  const routingApiKey = Deno.env.get('TOMTOM_ROUTING_API_KEY')
  const estimates = await Promise.all(
    candidates.map(async (operator, index) => {
      const routeEstimate = routingApiKey
        ? await calculateRoute(operator, latitude, longitude, routingApiKey)
        : null
      const straightLineDistance = Math.round(
        (distanceMeters(
          latitude,
          longitude,
          operator.current_latitude,
          operator.current_longitude,
        ) /
          1000) *
          10,
      ) / 10

      return {
        label: index === 0 ? 'Operador más cercano' : `Operador cercano ${index + 1}`,
        ...(routeEstimate || {
          distanceKm: straightLineDistance,
          distanceType: 'straight_line' as const,
          etaMinutes: null,
          travelTimeSeconds: null,
          trafficDelaySeconds: null,
          estimatedArrivalAt: null,
        }),
      }
    }),
  )

  return jsonResponse({
    status: 'available',
    trafficAvailable: estimates.some(
      (estimate) => estimate.distanceType === 'road' && estimate.etaMinutes !== null,
    ),
    reason: routingApiKey ? null : 'provider_unconfigured',
    availableOperatorsCount,
    estimates,
    computedAt: new Date().toISOString(),
  })
})
