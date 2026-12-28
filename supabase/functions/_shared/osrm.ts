export type OsrmCoordinate = {
  latitude: number
  longitude: number
}

export type OsrmLineString = {
  type: 'LineString'
  coordinates: [number, number][]
}

export type OsrmDrivingRoute = {
  distanceMeters: number
  durationSeconds: number
  geometry: OsrmLineString
}

export class OsrmRoutingError extends Error {
  constructor(
    public readonly reason:
      | 'provider_unconfigured'
      | 'routing_provider_error'
      | 'route_not_found',
    message: string,
  ) {
    super(message)
    this.name = 'OsrmRoutingError'
  }
}

function isCoordinatePair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    Number.isFinite(value[0]) &&
    value[0] >= -180 &&
    value[0] <= 180 &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[1]) &&
    value[1] >= -90 &&
    value[1] <= 90
  )
}

export async function getOsrmDrivingRoute(
  origin: OsrmCoordinate,
  destination: OsrmCoordinate,
): Promise<OsrmDrivingRoute> {
  const configuredBaseUrl = Deno.env.get('OSRM_BASE_URL')
  if (!configuredBaseUrl) {
    throw new OsrmRoutingError(
      'provider_unconfigured',
      'Configura un endpoint OSRM controlado antes de procesar ubicaciones.',
    )
  }
  let routeUrl: URL
  try {
    const baseUrl = new URL(configuredBaseUrl)
    if (!['http:', 'https:'].includes(baseUrl.protocol)) {
      throw new Error('Unsupported URL protocol')
    }
    routeUrl = new URL(
      `${baseUrl.toString().replace(/\/+$/, '')}/route/v1/driving/` +
        `${origin.longitude},${origin.latitude};` +
        `${destination.longitude},${destination.latitude}`,
    )
  } catch {
    throw new OsrmRoutingError(
      'routing_provider_error',
      'La URL configurada para OSRM no es válida.',
    )
  }

  routeUrl.searchParams.set('overview', 'full')
  routeUrl.searchParams.set('geometries', 'geojson')
  routeUrl.searchParams.set('steps', 'false')
  let response: Response
  try {
    response = await fetch(routeUrl, { signal: AbortSignal.timeout(10_000) })
  } catch (error) {
    throw new OsrmRoutingError(
      'routing_provider_error',
      error instanceof Error ? error.message : 'La consulta a OSRM falló.',
    )
  }

  if (!response.ok) {
    throw new OsrmRoutingError(
      'routing_provider_error',
      `OSRM respondió con HTTP ${response.status}.`,
    )
  }

  let data: {
    code?: unknown
    routes?: Array<{
      distance?: unknown
      duration?: unknown
      geometry?: { type?: unknown; coordinates?: unknown }
    }>
  }
  try {
    data = await response.json()
  } catch (error) {
    throw new OsrmRoutingError(
      'routing_provider_error',
      error instanceof Error ? error.message : 'OSRM devolvió JSON inválido.',
    )
  }

  if (data.code === 'NoRoute' || !data.routes?.length) {
    throw new OsrmRoutingError(
      'route_not_found',
      'OSRM no encontró una ruta vial entre los puntos.',
    )
  }

  const route = data.routes[0]
  const coordinates = route.geometry?.coordinates
  if (
    data.code !== 'Ok' ||
    typeof route.distance !== 'number' ||
    !Number.isFinite(route.distance) ||
    route.distance < 0 ||
    typeof route.duration !== 'number' ||
    !Number.isFinite(route.duration) ||
    route.duration < 0 ||
    route.geometry?.type !== 'LineString' ||
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    !coordinates.every(isCoordinatePair)
  ) {
    throw new OsrmRoutingError(
      'routing_provider_error',
      'OSRM devolvió una ruta incompleta o inválida.',
    )
  }

  return {
    distanceMeters: Math.round(route.distance),
    durationSeconds: Math.round(route.duration),
    geometry: {
      type: 'LineString',
      coordinates,
    },
  }
}
