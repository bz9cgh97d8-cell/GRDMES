import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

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

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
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
  if (!supabaseUrl || !supabaseAnonKey) {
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

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    return jsonResponse({ error: 'La sesión ya no es válida' }, 401)
  }

  const { data: serviceRequest, error: requestError } = await supabase
    .from('service_requests')
    .select(
      'id, customer_id, assigned_operator_id, pickup_latitude, pickup_longitude, status',
    )
    .eq('id', requestId)
    .maybeSingle()

  if (requestError) {
    console.error('No se pudo consultar la solicitud para calcular ETA')
    return jsonResponse({ error: 'No se pudo consultar la solicitud' }, 500)
  }
  if (!serviceRequest || serviceRequest.customer_id !== authData.user.id) {
    return jsonResponse({ error: 'No tienes acceso a esta solicitud' }, 403)
  }
  if (!serviceRequest.assigned_operator_id) {
    return jsonResponse({
      status: 'unavailable',
      reason: 'operator_not_assigned',
    })
  }
  if (!activeStatuses.has(serviceRequest.status)) {
    return jsonResponse({ status: 'unavailable', reason: 'service_not_active' })
  }
  if (
    serviceRequest.pickup_latitude == null ||
    serviceRequest.pickup_longitude == null
  ) {
    return jsonResponse({ status: 'unavailable', reason: 'pickup_location_missing' })
  }

  const { data: latestLocation, error: locationError } = await supabase
    .from('service_tracking')
    .select('latitude, longitude, observed_at')
    .eq('service_request_id', serviceRequest.id)
    .order('observed_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (locationError) {
    console.error('No se pudo consultar la ubicación reciente del operador')
    return jsonResponse({ error: 'No se pudo consultar la ubicación del operador' }, 500)
  }
  if (!latestLocation) {
    return jsonResponse({ status: 'unavailable', reason: 'operator_location_missing' })
  }

  const locationAgeMs = Date.now() - new Date(latestLocation.observed_at).getTime()
  if (!Number.isFinite(locationAgeMs) || locationAgeMs < 0 || locationAgeMs > 120_000) {
    return jsonResponse({ status: 'unavailable', reason: 'operator_location_stale' })
  }

  const routingApiKey = Deno.env.get('TOMTOM_ROUTING_API_KEY')
  if (!routingApiKey) {
    return jsonResponse({ status: 'unavailable', reason: 'provider_unconfigured' })
  }

  const routeCoordinates = [
    `${latestLocation.latitude},${latestLocation.longitude}`,
    `${serviceRequest.pickup_latitude},${serviceRequest.pickup_longitude}`,
  ].join(':')
  const routeUrl = new URL(
    `https://api.tomtom.com/routing/1/calculateRoute/${routeCoordinates}/json`,
  )
  routeUrl.searchParams.set('traffic', 'true')
  routeUrl.searchParams.set('routeType', 'fastest')
  routeUrl.searchParams.set('departAt', 'now')
  routeUrl.searchParams.set('computeTravelTimeFor', 'all')
  routeUrl.searchParams.set('key', routingApiKey)

  let routeResponse: Response
  try {
    routeResponse = await fetch(routeUrl, { signal: AbortSignal.timeout(10_000) })
  } catch (routeError) {
    console.error('Falló la consulta de tráfico y ruta', routeError)
    return jsonResponse({ status: 'unavailable', reason: 'routing_provider_error' })
  }

  if (!routeResponse.ok) {
    console.error('El proveedor de rutas rechazó la consulta', routeResponse.status)
    return jsonResponse({ status: 'unavailable', reason: 'routing_provider_error' })
  }

  let routeData: {
    routes?: Array<{
      summary?: {
        lengthInMeters?: number
        travelTimeInSeconds?: number
        trafficDelayInSeconds?: number
      }
    }>
  }
  try {
    routeData = await routeResponse.json()
  } catch (routeError) {
    console.error('El proveedor de rutas devolvió JSON inválido', routeError)
    return jsonResponse({ status: 'unavailable', reason: 'routing_provider_error' })
  }

  const summary = routeData.routes?.[0]?.summary
  const distanceMeters = summary?.lengthInMeters
  const travelTimeSeconds = summary?.travelTimeInSeconds
  const trafficDelaySeconds = summary?.trafficDelayInSeconds
  if (
    typeof distanceMeters !== 'number' ||
    typeof travelTimeSeconds !== 'number' ||
    !Number.isFinite(distanceMeters) ||
    !Number.isFinite(travelTimeSeconds) ||
    distanceMeters <= 0 ||
    travelTimeSeconds <= 0
  ) {
    return jsonResponse({ status: 'unavailable', reason: 'route_not_found' })
  }

  return jsonResponse({
    status: 'available',
    distanceMeters,
    distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
    travelTimeSeconds,
    etaMinutes: Math.max(1, Math.ceil(travelTimeSeconds / 60)),
    trafficDelaySeconds:
      typeof trafficDelaySeconds === 'number' &&
      Number.isFinite(trafficDelaySeconds)
      ? trafficDelaySeconds
      : null,
    estimatedArrivalAt: new Date(Date.now() + travelTimeSeconds * 1000).toISOString(),
    operatorLocationObservedAt: latestLocation.observed_at,
  })
})
