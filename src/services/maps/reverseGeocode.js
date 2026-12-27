const cache = new Map()
const pendingRequests = new Map()
let requestQueue = Promise.resolve()
let lastRequestAt = 0

async function fetchNominatim(url) {
  const elapsed = Date.now() - lastRequestAt
  if (elapsed < 1100) {
    await new Promise((resolve) => {
      window.setTimeout(resolve, 1100 - elapsed)
    })
  }
  lastRequestAt = Date.now()

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    throw new Error(`No se pudo consultar la ubicación (${response.status}).`)
  }
  return response.json()
}

function formatAddress(address = {}) {
  const road = [address.road, address.house_number].filter(Boolean).join(' ')
  const parts = [
    road,
    address.neighbourhood ||
      address.suburb ||
      address.quarter ||
      address.city_district,
    address.city || address.town || address.village || address.municipality,
    address.state,
  ].filter(Boolean)

  return [...new Set(parts)].join(', ')
}

async function fetchAddress(latitude, longitude) {
  const params = new URLSearchParams({
    addressdetails: '1',
    'accept-language': 'es',
    format: 'jsonv2',
    lat: latitude.toFixed(5),
    lon: longitude.toFixed(5),
    zoom: '18',
  })
  const result = await fetchNominatim(
    `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
  )
  return formatAddress(result.address) || result.name || result.display_name || ''
}

async function fetchLocationSearch(query) {
  const params = new URLSearchParams({
    addressdetails: '1',
    'accept-language': 'es',
    countrycodes: 'pa',
    format: 'jsonv2',
    limit: '5',
    q: query,
  })
  const results = await fetchNominatim(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
  )
  return results
    .filter(
      (result) =>
        Number.isFinite(Number(result.lat)) &&
        Number.isFinite(Number(result.lon)),
    )
    .map((result) => ({
      label:
        formatAddress(result.address) ||
        result.name ||
        result.display_name ||
        '',
      coordinates: [Number(result.lon), Number(result.lat)],
    }))
    .filter((result) => result.label)
}

export function searchLocations(query) {
  const normalizedQuery = typeof query === 'string' ? query.trim() : ''
  if (normalizedQuery.length < 3 || normalizedQuery.length > 120) {
    return Promise.reject(
      new Error('Escribe un lugar de al menos 3 caracteres para buscar.'),
    )
  }

  const request = requestQueue.then(() => fetchLocationSearch(normalizedQuery))
  requestQueue = request.then(
    () => undefined,
    () => undefined,
  )
  return request
}

export function reverseGeocode(latitude, longitude) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return Promise.reject(new Error('Las coordenadas no son válidas.'))
  }

  const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}`
  if (cache.has(key)) return Promise.resolve(cache.get(key))
  if (pendingRequests.has(key)) return pendingRequests.get(key)

  const request = requestQueue.then(() => fetchAddress(latitude, longitude))
  requestQueue = request.then(
    () => undefined,
    () => undefined,
  )
  const cachedRequest = request.then((address) => {
    cache.set(key, address)
    return address
  })
  pendingRequests.set(key, cachedRequest)
  cachedRequest.then(
    () => pendingRequests.delete(key),
    () => pendingRequests.delete(key),
  )

  return cachedRequest
}
