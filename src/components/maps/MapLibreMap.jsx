import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(mapLibreWorkerUrl)

const emptyMarkers = []
const emptyCoordinates = []
const emptyRouteLegs = []
const defaultMarkerColor = '#981b2b'
const markerSvgNamespace = 'http://www.w3.org/2000/svg'
const routeSourceId = 'service-route-legs'
const coverageSourceId = 'service-coverage-polygon'

function getRouteFeatureCollection(routeLegs) {
  return {
    type: 'FeatureCollection',
    features: routeLegs
      .filter(
        (leg) =>
          Array.isArray(leg.coordinates) && leg.coordinates.length >= 2,
      )
      .map((leg) => ({
        type: 'Feature',
        properties: { id: leg.id },
        geometry: { type: 'LineString', coordinates: leg.coordinates },
      })),
  }
}

function getCoverageFeatureCollection(coveragePolygon) {
  const ring = coveragePolygon?.coordinates?.[0]
  return {
    type: 'FeatureCollection',
    features:
      coveragePolygon?.type === 'Polygon' &&
      Array.isArray(ring) &&
      ring.length >= 4
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: coveragePolygon,
            },
          ]
        : [],
  }
}

function areCoordinatesEqual(left, right) {
  return (
    left.length === right.length &&
    left.every(
      (coordinate, index) =>
        coordinate[0] === right[index][0] &&
        coordinate[1] === right[index][1],
    )
  )
}

function updateMarkerElement(element, item) {
  const isTowMarker = item.icon === 'tow'
  element.className = [
    'map-marker',
    isTowMarker && 'map-marker--tow',
    item.draggable && 'map-marker--draggable',
  ]
    .filter(Boolean)
    .join(' ')
  element.setAttribute('aria-label', item.label || 'Ubicación')
  element.title = item.label || 'Ubicación'
  element.style.backgroundColor = item.color || defaultMarkerColor

  const existingIcon = element.querySelector('svg')
  if (!isTowMarker || existingIcon) {
    if (!isTowMarker) existingIcon?.remove()
    return
  }

  const icon = document.createElementNS(markerSvgNamespace, 'svg')
  for (const [attribute, value] of Object.entries({
    'aria-hidden': 'true',
    fill: 'none',
    height: '24',
    viewBox: '0 0 24 24',
    width: '24',
  })) {
    icon.setAttribute(attribute, value)
  }

  const elements = [
    [
      'path',
      {
        d: 'M3 17h12l2-6h3l2 4v2h-2M3 17H2v3h2M8 20h8M5 11h7l3 6M8 7l4 4',
      },
    ],
    ['circle', { cx: '6', cy: '20', r: '2' }],
    ['circle', { cx: '18', cy: '20', r: '2' }],
  ]
  for (const [tagName, attributes] of elements) {
    const child = document.createElementNS(markerSvgNamespace, tagName)
    for (const [attribute, value] of Object.entries(attributes)) {
      child.setAttribute(attribute, value)
    }
    icon.append(child)
  }
  icon.setAttribute('stroke', 'currentColor')
  icon.setAttribute('stroke-linecap', 'round')
  icon.setAttribute('stroke-linejoin', 'round')
  icon.setAttribute('stroke-width', '1.8')
  element.append(icon)
}

function MapLibreMap({
  center,
  fitCoordinates = emptyCoordinates,
  marker,
  markers = emptyMarkers,
  routeLegs = emptyRouteLegs,
  coveragePolygon = null,
  onMarkerSelect,
  onMarkerDragEnd,
  onLocationSelect,
  provider,
  selectionEnabled = false,
  zoom = 12,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef(new Map())
  const lastViewportRef = useRef(null)
  const onLocationSelectRef = useRef(onLocationSelect)
  const onMarkerSelectRef = useRef(onMarkerSelect)
  const onMarkerDragEndRef = useRef(onMarkerDragEnd)
  const selectionEnabledRef = useRef(selectionEnabled)
  const initialViewRef = useRef({ center, zoom })
  const [loaded, setLoaded] = useState(false)
  const [mapError, setMapError] = useState('')
  const allMarkers = useMemo(
    () => [
      ...markers,
      ...(marker
        ? [
            {
              id: '__primary__',
              label: 'Ubicación seleccionada',
              coordinates: marker,
            },
          ]
        : []),
    ],
    [marker, markers],
  )

  useEffect(() => {
    onLocationSelectRef.current = onLocationSelect
  }, [onLocationSelect])

  useEffect(() => {
    onMarkerSelectRef.current = onMarkerSelect
  }, [onMarkerSelect])

  useEffect(() => {
    onMarkerDragEndRef.current = onMarkerDragEnd
  }, [onMarkerDragEnd])

  useEffect(() => {
    selectionEnabledRef.current = selectionEnabled
  }, [selectionEnabled])

  useEffect(() => {
    if (!containerRef.current) return undefined

    const map = new MapLibre({
      attributionControl: true,
      center: initialViewRef.current.center,
      container: containerRef.current,
      style: provider.styleUrl,
      zoom: initialViewRef.current.zoom,
    })
    mapRef.current = map
    const mapMarkers = markersRef.current
    map.addControl(
      new NavigationControl({ showCompass: false }),
      'top-right',
    )
    map.on('load', () => {
      map.addSource(routeSourceId, {
        type: 'geojson',
        data: getRouteFeatureCollection(emptyRouteLegs),
      })
      map.addLayer({
        id: 'route-operator-to-pickup',
        type: 'line',
        source: routeSourceId,
        filter: ['==', ['get', 'id'], 'operator-to-pickup'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#1d4ed8',
          'line-width': 5,
          'line-opacity': 0.9,
        },
      })
      map.addLayer({
        id: 'route-pickup-to-destination',
        type: 'line',
        source: routeSourceId,
        filter: ['==', ['get', 'id'], 'pickup-to-destination'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#059669',
          'line-width': 5,
          'line-opacity': 0.9,
        },
      })
      map.addSource(coverageSourceId, {
        type: 'geojson',
        data: getCoverageFeatureCollection(null),
      })
      map.addLayer({
        id: 'service-coverage-fill',
        type: 'fill',
        source: coverageSourceId,
        paint: {
          'fill-color': '#2563eb',
          'fill-opacity': 0.1,
        },
      })
      map.addLayer({
        id: 'service-coverage-outline',
        type: 'line',
        source: coverageSourceId,
        paint: {
          'line-color': '#1d4ed8',
          'line-width': 2,
          'line-dasharray': [2, 1],
        },
      })
      setLoaded(true)
      setMapError('')
    })
    map.on('error', (event) => {
      setMapError(
        event.error instanceof Error
          ? event.error.message
          : 'No se pudo cargar una parte del mapa.',
      )
    })
    map.on('click', (event) => {
      if (selectionEnabledRef.current) {
        onLocationSelectRef.current?.([event.lngLat.lng, event.lngLat.lat])
      }
    })

    return () => {
      mapMarkers.forEach((mapMarker) => mapMarker.remove())
      mapMarkers.clear()
      map.remove()
      mapRef.current = null
    }
  }, [provider.styleUrl])

  useEffect(() => {
    if (!loaded || !mapRef.current) return

    const routeSource = mapRef.current.getSource(routeSourceId)
    if (routeSource) {
      routeSource.setData(getRouteFeatureCollection(routeLegs))
    }
    const coverageSource = mapRef.current.getSource(coverageSourceId)
    if (coverageSource) {
      coverageSource.setData(getCoverageFeatureCollection(coveragePolygon))
    }
  }, [coveragePolygon, loaded, routeLegs])

  useEffect(() => {
    if (!loaded || !mapRef.current) return

    const previousViewport = lastViewportRef.current
    if (
      previousViewport &&
      previousViewport.zoom === zoom &&
      areCoordinatesEqual(previousViewport.center, [center]) &&
      areCoordinatesEqual(previousViewport.fitCoordinates, fitCoordinates)
    ) {
      return
    }

    lastViewportRef.current = {
      center: [center],
      fitCoordinates: fitCoordinates.map((coordinates) => [...coordinates]),
      zoom,
    }

    if (fitCoordinates.length > 1) {
      const bounds = new LngLatBounds(fitCoordinates[0], fitCoordinates[0])
      fitCoordinates.slice(1).forEach((coordinates) => bounds.extend(coordinates))
      mapRef.current.fitBounds(bounds, {
        duration: 700,
        maxZoom: 14,
        padding: 56,
      })
      return
    }
    mapRef.current.easeTo({ center, duration: 700, zoom })
  }, [center, fitCoordinates, loaded, zoom])

  useEffect(() => {
    if (!mapRef.current) return

    const nextIds = new Set(allMarkers.map((item) => item.id))
    markersRef.current.forEach((mapMarker, id) => {
      if (!nextIds.has(id)) {
        mapMarker.remove()
        markersRef.current.delete(id)
      }
    })

    allMarkers.forEach((item) => {
      let mapMarker = markersRef.current.get(item.id)
      if (!mapMarker) {
        const element = document.createElement('button')
        element.type = 'button'
        updateMarkerElement(element, item)
        element.addEventListener('click', () =>
          onMarkerSelectRef.current?.(item.id),
        )
        mapMarker = new Marker({
          element,
          color: item.color || defaultMarkerColor,
          draggable: Boolean(item.draggable),
        })
          .setLngLat(item.coordinates)
          .addTo(mapRef.current)
        mapMarker.on('dragend', () => {
          const position = mapMarker.getLngLat()
          onMarkerDragEndRef.current?.(item.id, [position.lng, position.lat])
        })
        markersRef.current.set(item.id, mapMarker)
      } else {
        mapMarker.setLngLat(item.coordinates)
        mapMarker.setDraggable(Boolean(item.draggable))
        const element = mapMarker.getElement()
        updateMarkerElement(element, item)
      }
    })
  }, [allMarkers, loaded])

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl bg-slate-100">
      <div
        aria-label={
          selectionEnabled
            ? `Mapa base de ${provider.label}. Toca el mapa o arrastra el marcador para fijar la ubicación.`
            : `Mapa base de ${provider.label}.`
        }
        className="absolute inset-0"
        ref={containerRef}
        role="region"
        style={{ height: '100%', width: '100%' }}
      />
      {!loaded && !mapError && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-slate-100/80">
          <p aria-live="polite" className="text-sm font-medium text-slate-600">
            Cargando mapa base de OpenStreetMap...
          </p>
        </div>
      )}
      {mapError && (
        <p
          aria-live="polite"
          className="absolute left-3 right-3 top-3 rounded-lg border border-red-200 bg-white/95 px-3 py-2 text-sm text-red-800 shadow-sm"
          role="alert"
        >
          Error al cargar el mapa: {mapError}
        </p>
      )}
    </div>
  )
}

export default MapLibreMap
