import { useEffect, useMemo, useState } from 'react'
import MapLibreMap from '../../components/maps/MapLibreMap.jsx'
import Icon from '../../components/ui/Icon.jsx'
import openFreeMapProvider from '../../services/maps/openFreeMapProvider.js'
import {
  getCoverageZone,
  saveCoverageZone,
} from '../../services/serviceRequestService.js'

const initialCenter = [-79.48, 9.04]

function isCoordinatePair(point) {
  return (
    Array.isArray(point) &&
    point.length >= 2 &&
    Number.isFinite(Number(point[0])) &&
    Number(point[0]) >= -180 &&
    Number(point[0]) <= 180 &&
    Number.isFinite(Number(point[1])) &&
    Number(point[1]) >= -90 &&
    Number(point[1]) <= 90
  )
}

function removeRepeatedClosingPoint(ring) {
  if (ring.length < 2) return ring
  const first = ring[0]
  const last = ring[ring.length - 1]
  return first[0] === last[0] && first[1] === last[1]
    ? ring.slice(0, -1)
    : ring
}

function closeRing(points) {
  const ring = points.map((point) => [Number(point.longitude), Number(point.latitude)])
  if (ring.length > 0) ring.push([...ring[0]])
  return ring
}

function loadCoordinates(geojson) {
  const ring = geojson?.coordinates?.[0]
  if (!Array.isArray(ring)) {
    throw new Error('La configuración guardada no contiene un anillo GeoJSON.')
  }
  const points = removeRepeatedClosingPoint(ring)
  if (points.length < 3 || !points.every(isCoordinatePair)) {
    throw new Error('La configuración guardada tiene vértices inválidos.')
  }
  return points.map(([longitude, latitude]) => ({
    longitude: Number(longitude),
    latitude: Number(latitude),
  }))
}

function isValidSimplePolygon(points) {
  if (points.length < 3 || points.some(
    (point) =>
      !Number.isFinite(Number(point.longitude)) ||
      !Number.isFinite(Number(point.latitude)) ||
      point.longitude === '' ||
      point.latitude === '' ||
      Number(point.longitude) < -180 ||
      Number(point.longitude) > 180 ||
      Number(point.latitude) < -90 ||
      Number(point.latitude) > 90,
  )) {
    return false
  }

  const ring = closeRing(points)
  const orientation = (a, b, c) =>
    (b[1] - a[1]) * (c[0] - b[0]) -
    (b[0] - a[0]) * (c[1] - b[1])
  const intersects = (a, b, c, d) => {
    const first = orientation(a, b, c)
    const second = orientation(a, b, d)
    const third = orientation(c, d, a)
    const fourth = orientation(c, d, b)
    return first * second < 0 && third * fourth < 0
  }

  for (let firstEdge = 0; firstEdge < ring.length - 1; firstEdge += 1) {
    for (
      let secondEdge = firstEdge + 1;
      secondEdge < ring.length - 1;
      secondEdge += 1
    ) {
      if (
        secondEdge === firstEdge + 1 ||
        (firstEdge === 0 && secondEdge === ring.length - 2)
      ) {
        continue
      }
      if (
        intersects(
          ring[firstEdge],
          ring[firstEdge + 1],
          ring[secondEdge],
          ring[secondEdge + 1],
        )
      ) {
        return false
      }
    }
  }
  return true
}

function AdminCoveragePage() {
  const [coordinates, setCoordinates] = useState([])
  const [zoneName, setZoneName] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    getCoverageZone()
      .then((zone) => {
        if (!active) return
        setZoneName(zone.name)
        setCoordinates(loadCoordinates(zone.coverage_geojson))
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudo cargar el polígono.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const usableCoordinates = useMemo(
    () =>
      coordinates
        .filter(
          (point) =>
            point.longitude !== '' &&
            point.latitude !== '' &&
            Number.isFinite(Number(point.longitude)) &&
            Number.isFinite(Number(point.latitude)),
        )
        .map((point) => [Number(point.longitude), Number(point.latitude)]),
    [coordinates],
  )
  const coveragePolygon = useMemo(
    () => ({
      type: 'Polygon',
      coordinates:
        usableCoordinates.length >= 3
          ? [[...usableCoordinates, [...usableCoordinates[0]]]]
          : [],
    }),
    [usableCoordinates],
  )
  const mapCenter =
    usableCoordinates[0] || initialCenter
  const markers = useMemo(
    () =>
      usableCoordinates.map((point, index) => ({
        id: `coverage:${index}`,
        label: `Vértice ${index + 1} del polígono`,
        color: '#1d4ed8',
        coordinates: point,
        draggable: true,
      })),
    [usableCoordinates],
  )

  function updateCoordinate(index, field, value) {
    setCoordinates((current) =>
      current.map((point, pointIndex) =>
        pointIndex === index
          ? { ...point, [field]: value === '' ? '' : Number(value) }
          : point,
      ),
    )
    setNotice('')
  }

  function handleMarkerDragEnd(markerId, point) {
    const index = Number(markerId.replace('coverage:', ''))
    if (!Number.isInteger(index)) return
    setCoordinates((current) =>
      current.map((coordinate, pointIndex) =>
        pointIndex === index
          ? { longitude: point[0], latitude: point[1] }
          : coordinate,
      ),
    )
    setNotice('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!isValidSimplePolygon(coordinates)) {
      setError(
        'Agrega al menos tres vértices válidos y verifica que los lados no se crucen.',
      )
      return
    }

    setSaving(true)
    try {
      const savedZone = await saveCoverageZone({
        type: 'Polygon',
        coordinates: [closeRing(coordinates)],
      })
      setZoneName(savedZone.name)
      setCoordinates(loadCoordinates(savedZone.coverage_geojson))
      setNotice('El polígono de cobertura se guardó correctamente.')
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo guardar el polígono.',
      )
    } finally {
      setSaving(false)
    }
  }

  function addVertex() {
    const lastPoint = [...coordinates]
      .reverse()
      .find(
        (point) =>
          point.longitude !== '' &&
          point.latitude !== '' &&
          Number.isFinite(Number(point.longitude)) &&
          Number.isFinite(Number(point.latitude)),
      )
    setCoordinates((current) => [
      ...current,
      lastPoint
        ? {
            longitude: Number(lastPoint.longitude) + 0.01,
            latitude: Number(lastPoint.latitude),
          }
        : { longitude: initialCenter[0], latitude: initialCenter[1] },
    ])
  }

  return (
    <div>
      <p className="section-eyebrow">Despacho y cobertura</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Polígono de cobertura
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        La recogida y el destino se comparan con este polígono GPS. La
        ubicación del operador no determina la cobertura. Arrastra los puntos
        en el mapa o ajusta sus coordenadas; no se usan radios ni distancias
        rectas para el precio.
      </p>
      {error && <Alert message={error} />}
      {notice && (
        <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="mt-8 text-sm text-slate-500">Cargando polígono...</p>
      ) : (
        <form
          className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]"
          onSubmit={handleSubmit}
        >
          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="text-sm font-semibold text-slate-900">
                {zoneName || 'Área de servicio'}
              </h2>
              <span className="text-xs text-slate-500">
                Arrastra cada vértice para editar el límite
              </span>
            </div>
            <div className="h-[min(68vh,720px)] min-h-[430px]">
              <MapLibreMap
                center={mapCenter}
                fitCoordinates={usableCoordinates}
                markers={markers}
                onMarkerDragEnd={handleMarkerDragEnd}
                coveragePolygon={coveragePolygon}
                provider={openFreeMapProvider}
                zoom={11}
              />
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-950">Vértices GPS</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Longitud primero, latitud después. El sistema cierra el
                  polígono al guardar.
                </p>
              </div>
              <Icon className="text-blue-800" name="map" />
            </div>
            <div className="mt-4 max-h-[46vh] space-y-3 overflow-y-auto pr-1">
              {coordinates.map((point, index) => (
                <fieldset
                  className="rounded-xl border border-slate-200 p-3"
                  key={index}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <legend className="text-xs font-semibold text-slate-800">
                      Vértice {index + 1}
                    </legend>
                    <button
                      aria-label={`Eliminar vértice ${index + 1}`}
                      className="text-xs font-semibold text-red-700 disabled:opacity-40"
                      disabled={coordinates.length <= 3}
                      onClick={() =>
                        setCoordinates((current) =>
                          current.filter((_, pointIndex) => pointIndex !== index),
                        )
                      }
                      type="button"
                    >
                      Eliminar
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Longitud"
                      onChange={(value) =>
                        updateCoordinate(index, 'longitude', value)
                      }
                      value={point.longitude}
                    />
                    <Input
                      label="Latitud"
                      onChange={(value) =>
                        updateCoordinate(index, 'latitude', value)
                      }
                      value={point.latitude}
                    />
                  </div>
                </fieldset>
              ))}
            </div>
            <button
              className="mt-3 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              onClick={addVertex}
              type="button"
            >
              Agregar vértice
            </button>
            <button
              className="mt-3 min-h-11 w-full rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
              disabled={saving}
              type="submit"
            >
              {saving ? 'Guardando...' : 'Guardar cobertura'}
            </button>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              La tarifa base configurada se aplica solo cuando ambos puntos
              están dentro del área. Si uno queda fuera, la solicitud
              necesitará una cotización adicional.
            </p>
          </section>
        </form>
      )}
    </div>
  )
}

function Input({ label, onChange, value }) {
  return (
    <label className="block text-xs font-medium text-slate-600">
      {label}
      <input
        className="auth-input mt-1"
        max={label === 'Longitud' ? 180 : 90}
        min={label === 'Longitud' ? -180 : -90}
        onChange={(event) => onChange(event.target.value)}
        required
        step="0.000001"
        type="number"
        value={value}
      />
    </label>
  )
}

function Alert({ message }) {
  return (
    <p
      className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
      role="alert"
    >
      {message}
    </p>
  )
}

export default AdminCoveragePage
