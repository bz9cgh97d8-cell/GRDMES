import { useEffect, useState } from 'react'
import { reverseGeocode } from '../../services/maps/reverseGeocode.js'

function LocationAddress({
  address,
  district,
  fallback = 'Nombre de ubicación no disponible',
  label,
  latitude,
  longitude,
  province,
}) {
  const [resolution, setResolution] = useState({ key: '', value: '' })
  const areaLabel = [district, province].filter(Boolean).join(', ')
  const hasCoordinates =
    typeof latitude === 'number' && typeof longitude === 'number'
  const locationKey = hasCoordinates
    ? `${latitude.toFixed(5)},${longitude.toFixed(5)}`
    : ''
  const resolvedAddress =
    resolution.key === locationKey ? resolution.value : ''
  const isResolving =
    hasCoordinates && !address?.trim() && resolution.key !== locationKey

  useEffect(() => {
    let active = true
    if (address?.trim() || !hasCoordinates) return undefined

    reverseGeocode(latitude, longitude)
      .then((name) => {
        if (active) setResolution({ key: locationKey, value: name })
      })
      .catch(() => {
        if (active) setResolution({ key: locationKey, value: '' })
      })

    return () => {
      active = false
    }
  }, [address, hasCoordinates, latitude, locationKey, longitude])

  const value =
    address?.trim() ||
    resolvedAddress ||
    (isResolving
      ? 'Buscando nombre de ubicación…'
      : areaLabel || fallback)

  return (
    <p className="text-sm text-slate-600">
      {label}: {value}
      {!address?.trim() && resolvedAddress && hasCoordinates && (
        <>
          {' '}
          <a
            className="text-xs text-slate-500 underline"
            href="https://www.openstreetmap.org/copyright"
            rel="noreferrer"
            target="_blank"
          >
            © OpenStreetMap contributors
          </a>
        </>
      )}
    </p>
  )
}

export default LocationAddress
