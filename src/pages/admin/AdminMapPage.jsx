import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import LocationAddress from '../../components/maps/LocationAddress.jsx'
import MapLibreMap from '../../components/maps/MapLibreMap.jsx'
import Icon from '../../components/ui/Icon.jsx'
import openFreeMapProvider from '../../services/maps/openFreeMapProvider.js'
import {
  getAdminOperators,
  getAdminTowRequests,
  getOperatorEta,
  subscribeToAdminOperatorLocations,
  subscribeToAdminTowRequests,
} from '../../services/serviceRequestService.js'
import { supabaseClient } from '../../lib/supabaseClient.js'

const initialCenter = [-79.63, 8.94]
const operatorActiveStatuses = new Set([
  'operator_assigned',
  'accepted',
  'picked_up',
  'delivered',
  'operator_en_route',
  'operator_on_site',
])
const requestStatusLabels = {
  operator_assigned: 'Pendiente de aceptación',
  accepted: 'Aceptada',
  picked_up: 'Recogido',
  delivered: 'Entregado',
  operator_en_route: 'Operador en camino',
  operator_on_site: 'Operador en ubicación',
}

function isOperatorLocationFresh(operator, now) {
  const lastSeenAt = new Date(operator.last_seen_at || '').getTime()
  const age = now - lastSeenAt
  return Number.isFinite(lastSeenAt) && age >= 0 && age < 2 * 60 * 1000
}

function AdminMapPage() {
  const [operators, setOperators] = useState([])
  const [requests, setRequests] = useState([])
  const [selectedOperatorId, setSelectedOperatorId] = useState('')
  const [routeState, setRouteState] = useState({
    requestId: null,
    data: null,
    error: '',
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [realtimeStatus, setRealtimeStatus] = useState({
    operators: false,
    requests: false,
  })
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const latestMapRequest = useRef(0)

  const loadMapData = useCallback(
    () =>
      Promise.all([
        getAdminOperators(),
        getAdminTowRequests({ includeAcceptance: false }),
      ]),
    [],
  )

  useEffect(() => {
    let active = true
    const applyMapData = (requestId, [nextOperators, nextRequests]) => {
      if (!active || requestId !== latestMapRequest.current) return
      setOperators(nextOperators)
      setRequests(nextRequests)
      setError('')
    }
    const applyLoadError = (requestId, loadError) => {
      if (!active || requestId !== latestMapRequest.current) return
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar las posiciones GPS.',
      )
    }
    const finishLoad = (requestId) => {
      if (active && requestId === latestMapRequest.current) {
        setLoading(false)
      }
    }
    const refreshMapData = () => {
      const requestId = ++latestMapRequest.current
      loadMapData()
        .then((data) => applyMapData(requestId, data))
        .catch((loadError) => applyLoadError(requestId, loadError))
        .finally(() => finishLoad(requestId))
    }

    const initialRequestId = ++latestMapRequest.current
    loadMapData()
      .then((data) => applyMapData(initialRequestId, data))
      .catch((loadError) => applyLoadError(initialRequestId, loadError))
      .finally(() => finishLoad(initialRequestId))

    const operatorChannel = subscribeToAdminOperatorLocations(
      refreshMapData,
      (status) => {
        if (active) {
          setRealtimeStatus((current) => ({
            ...current,
            operators: status === 'SUBSCRIBED',
          }))
          if (status === 'SUBSCRIBED') refreshMapData()
        }
      },
    )
    const requestChannel = subscribeToAdminTowRequests(
      refreshMapData,
      (status) => {
        if (active) {
          setRealtimeStatus((current) => ({
            ...current,
            requests: status === 'SUBSCRIBED',
          }))
          if (status === 'SUBSCRIBED') refreshMapData()
        }
      },
    )
    const refreshInterval = window.setInterval(refreshMapData, 30000)
    const freshnessInterval = window.setInterval(
      () => setCurrentTime(Date.now()),
      15000,
    )
    window.addEventListener('online', refreshMapData)

    return () => {
      active = false
      latestMapRequest.current += 1
      window.removeEventListener('online', refreshMapData)
      window.clearInterval(refreshInterval)
      window.clearInterval(freshnessInterval)
      supabaseClient?.removeChannel(operatorChannel)
      supabaseClient?.removeChannel(requestChannel)
    }
  }, [loadMapData])

  const locatedOperators = useMemo(
    () =>
      operators.filter(
        (operator) =>
          ['available', 'busy'].includes(operator.availability) &&
          Number.isFinite(operator.current_latitude) &&
          Number.isFinite(operator.current_longitude),
      ),
    [operators],
  )
  const freshOperators = locatedOperators.filter((operator) =>
    isOperatorLocationFresh(operator, currentTime),
  )
  const staleOperators = locatedOperators.filter(
    (operator) => !isOperatorLocationFresh(operator, currentTime),
  )
  const realtimeChannelCount = Object.values(realtimeStatus).filter(Boolean).length
  const realtimeLabel =
    loading
      ? 'Cargando GPS'
      : error
        ? 'Conexión con error'
        : realtimeChannelCount === 2
          ? 'Realtime conectado'
          : realtimeChannelCount === 1
            ? 'Realtime parcial · respaldo cada 30 s'
            : 'Sin Realtime · consulta cada 30 s'
  const realtimeDotColor =
    loading
      ? 'bg-amber-500'
      : error
        ? 'bg-red-500'
        : realtimeChannelCount === 2
          ? 'bg-emerald-500'
          : 'bg-amber-500'

  const activeRequests = requests.filter((request) =>
    operatorActiveStatuses.has(request.status),
  )

  const selectedOperator = locatedOperators.find(
    (operator) => operator.id === selectedOperatorId,
  )
  const selectedRequests = activeRequests.filter(
    (request) => request.assigned_operator_id === selectedOperatorId,
  )
  const selectedRequest = selectedRequests[0] || null

  const mapMarkers = [
    ...locatedOperators.map((operator) => {
        const fresh = isOperatorLocationFresh(operator, currentTime)
        const availabilityLabel =
          operator.availability === 'available' ? 'Disponible' : 'En asistencia'
        return {
          id: `operator:${operator.id}`,
          label: fresh
            ? `${operator.full_name} · ${availabilityLabel}`
            : `${operator.full_name} · Última posición conocida · GPS desactualizado`,
          color: fresh
            ? operator.availability === 'available'
              ? '#15803d'
              : '#dc2626'
            : '#64748b',
          icon: 'tow',
          coordinates: [operator.current_longitude, operator.current_latitude],
        }
      }),
    ...(selectedRequest &&
    Number.isFinite(selectedRequest.pickup_longitude) &&
    Number.isFinite(selectedRequest.pickup_latitude)
      ? [
            {
              id: 'selected-request-pickup',
              label: 'Recogida de la solicitud seleccionada',
              color: '#981b2b',
              coordinates: [
                selectedRequest.pickup_longitude,
                selectedRequest.pickup_latitude,
              ],
            },
            ...(Number.isFinite(selectedRequest.destination_longitude) &&
            Number.isFinite(selectedRequest.destination_latitude)
              ? [
                  {
                    id: 'selected-request-destination',
                    label: 'Destino de la solicitud seleccionada',
                    color: '#334155',
                    coordinates: [
                      selectedRequest.destination_longitude,
                      selectedRequest.destination_latitude,
                    ],
                  },
                ]
              : []),
        ]
      : []),
  ]

  const selectedRequestId = selectedRequest?.id ?? null
  useEffect(() => {
    if (!selectedRequestId) return undefined

    let active = true
    const refreshRoute = () => {
      getOperatorEta(selectedRequestId)
        .then((data) => {
          if (active) {
            setRouteState({
              requestId: selectedRequestId,
              data,
              error: '',
            })
          }
        })
        .catch((routeError) => {
          if (active) {
            setRouteState({
              requestId: selectedRequestId,
              data: null,
              error:
                routeError instanceof Error
                  ? routeError.message
                  : 'No se pudo consultar la ruta OSRM.',
            })
          }
        })
    }
    refreshRoute()
    const interval = window.setInterval(refreshRoute, 30000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [selectedRequestId])

  const routeResult =
    routeState.requestId === selectedRequest?.id
      ? routeState.data
      : null
  const routeLegs = useMemo(
    () =>
      routeResult?.status === 'available'
        ? [
            {
              id: 'operator-to-pickup',
              coordinates:
                routeResult.legs.operatorToPickup.geometry.coordinates,
            },
            {
              id: 'pickup-to-destination',
              coordinates:
                routeResult.legs.pickupToDestination.geometry.coordinates,
            },
          ]
        : [],
    [routeResult],
  )

  const availableCount = freshOperators.filter(
    (operator) => operator.availability === 'available',
  ).length
  const busyCount = freshOperators.filter(
    (operator) => operator.availability === 'busy',
  ).length
  const staleCount = staleOperators.length

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Despacho</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            Mapa en tiempo real
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            La vigencia GPS refleja la última comunicación, no el movimiento
            del vehículo. El estado operativo se muestra por separado.
          </p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
          <span
            className={`size-2 rounded-full ${realtimeDotColor}`}
          />
          {realtimeLabel}
        </span>
      </div>

      {error && (
        <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section
          aria-label="Ubicación de operadores de grúa"
          className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-sm font-semibold text-slate-800">
              {locatedOperators.length} operador
              {locatedOperators.length === 1 ? '' : 'es'} con ubicación guardada
            </p>
            <div className="flex flex-wrap gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-green-700" />
                {availableCount} disponible{availableCount === 1 ? '' : 's'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-red-600" />
                {busyCount} en asistencia
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-slate-500" />
                {staleCount} con GPS antiguo
              </span>
            </div>
          </div>
          <div className="h-[min(68vh,720px)] min-h-[430px]">
            <MapLibreMap
              center={
                routeResult?.status === 'available'
                  ? routeResult.operatorCoordinates
                  : selectedOperator
                  ? [
                      selectedOperator.current_longitude,
                      selectedOperator.current_latitude,
                    ]
                  : initialCenter
              }
              fitCoordinates={
                routeResult?.status === 'available'
                  ? [
                      ...routeResult.legs.operatorToPickup.geometry
                        .coordinates,
                      ...routeResult.legs.pickupToDestination.geometry
                        .coordinates,
                    ]
                  : []
              }
              markers={mapMarkers}
              onMarkerSelect={(markerId) =>
                setSelectedOperatorId(markerId.replace('operator:', ''))
              }
              provider={openFreeMapProvider}
              routeLegs={routeLegs}
              zoom={selectedOperator || routeResult?.status === 'available' ? 14 : 10}
            />
          </div>
          <p className="px-1 pt-3 text-xs leading-5 text-slate-500">
            Selecciona un icono de grúa para ver sus datos. La última posición
            conocida se conserva en gris si supera dos minutos; no se usa para
            asignar servicios hasta recibir una ubicación GPS reciente.
          </p>
        </section>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-950">
                  Operadores en el mapa
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Las posiciones antiguas aparecen en gris como referencia.
                </p>
              </div>
              <Icon className="text-blue-800" name="tow" />
            </div>
            {locatedOperators.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                No hay operadores con una ubicación GPS guardada.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {locatedOperators.map((operator) => {
                  const fresh = isOperatorLocationFresh(operator, currentTime)
                  return (
                  <li key={operator.id}>
                    <button
                      className={`flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition ${
                        selectedOperatorId === operator.id
                          ? 'border-blue-300 bg-blue-50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                      onClick={() => setSelectedOperatorId(operator.id)}
                      type="button"
                    >
                      <span
                        className={`grid size-9 shrink-0 place-items-center rounded-full text-white ${
                          !fresh
                            ? 'bg-slate-500'
                            : operator.availability === 'available'
                              ? 'bg-green-700'
                              : 'bg-red-600'
                        }`}
                      >
                        <Icon className="size-5" name="tow" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">
                          {operator.full_name}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-600">
                          {fresh
                            ? operator.availability === 'available'
                              ? 'Disponible'
                              : 'En asistencia'
                            : 'Última posición conocida · GPS desactualizado'}
                        </span>
                      </span>
                    </button>
                  </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-950">
              {selectedOperator
                ? 'Detalle del operador'
                : 'Detalle en tiempo real'}
            </h2>
            {selectedOperator ? (
              <div className="mt-3 space-y-2 text-sm">
                <p className="font-medium text-slate-900">{selectedOperator.full_name}</p>
                <p className="text-slate-600">{selectedOperator.phone}</p>
                <p className="text-slate-600">{selectedOperator.email}</p>
                <p className="text-slate-600">
                  Estado operativo:{' '}
                  {selectedOperator.availability === 'available'
                    ? 'Disponible'
                    : 'En asistencia'}
                  {' · '}
                  {[selectedOperator.district, selectedOperator.province]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                <p
                  className={
                    isOperatorLocationFresh(selectedOperator, currentTime)
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }
                >
                  Comunicación GPS:{' '}
                  {isOperatorLocationFresh(selectedOperator, currentTime)
                    ? 'actualizada recientemente'
                    : 'sin actualización reciente'}
                </p>
                <p className="text-xs text-slate-500">
                  {selectedOperator.last_seen_at
                    ? `Última actualización GPS: ${new Date(selectedOperator.last_seen_at).toLocaleTimeString('es-PA')}`
                    : 'Sin registro de la última actualización GPS'}
                </p>
                {selectedOperator.availability === 'busy' && (
                  <div className="mt-4 border-t border-slate-200 pt-4">
                    <h3 className="font-semibold text-slate-900">
                      Asistencia asignada
                    </h3>
                    {selectedRequests.length > 0 ? (
                      <div className="mt-3 space-y-4">
                        {selectedRequests.map((request) => (
                          <div className="space-y-2 text-sm" key={request.id}>
                            <p className="font-medium text-slate-900">
                              Solicitud {request.request_number}
                            </p>
                            <p className="text-slate-600">
                              Estado: {requestStatusLabels[request.status] || request.status}
                            </p>
                            <p className="text-slate-600">
                              Teléfono del cliente: {request.customer_phone}
                            </p>
                            <LocationAddress
                              address={request.pickup_address}
                              district={request.pickup_district}
                              fallback="Ubicación GPS del cliente"
                              label="Ubicación del cliente"
                              latitude={request.pickup_latitude}
                              longitude={request.pickup_longitude}
                              province={request.pickup_province}
                            />
                            <LocationAddress
                              address={request.destination_address}
                              fallback="Ubicación GPS del destino"
                              label="Destino"
                              latitude={request.destination_latitude}
                              longitude={request.destination_longitude}
                            />
                            <p className="text-xs text-slate-600">
                              Cobertura:{' '}
                              {request.requires_additional_quote
                                ? 'cotización adicional pendiente'
                                : 'dentro del polígono'}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-slate-600">
                        No hay una asistencia activa asignada a este operador.
                      </p>
                    )}
                    {selectedRequest && (
                      <div className="mt-4 border-t border-slate-200 pt-4">
                        <h3 className="font-semibold text-slate-900">
                          Recorridos OSRM · {selectedRequest.request_number}
                        </h3>
                        {routeState.error ? (
                          <p className="mt-2 text-sm text-red-700">
                            {routeState.error}
                          </p>
                        ) : routeResult?.status === 'available' ? (
                          <div className="mt-2 space-y-2 text-sm text-slate-700">
                            <p>
                              Operador → recogida:{' '}
                              {(routeResult.legs.operatorToPickup.distanceMeters /
                                1000).toFixed(1)}{' '}
                              km ·{' '}
                              {Math.ceil(
                                routeResult.legs.operatorToPickup.durationSeconds /
                                  60,
                              )}{' '}
                              min
                            </p>
                            <p>
                              Recogida → destino:{' '}
                              {(routeResult.legs.pickupToDestination.distanceMeters /
                                1000).toFixed(1)}{' '}
                              km ·{' '}
                              {Math.ceil(
                                routeResult.legs.pickupToDestination.durationSeconds /
                                  60,
                              )}{' '}
                              min
                            </p>
                            <p className="font-semibold">
                              Total:{' '}
                              {(routeResult.totalDistanceMeters / 1000).toFixed(1)}{' '}
                              km ·{' '}
                              {Math.ceil(routeResult.totalDurationSeconds / 60)} min
                            </p>
                          </div>
                        ) : (
                          <p className="mt-2 text-sm text-slate-600">
                            {routeResult?.reason
                              ? 'Ruta no disponible: no se mostrará una distancia aproximada.'
                              : 'Consultando los recorridos; se requiere GPS reciente del operador.'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Selecciona un operador en el mapa o en la lista para ver sus
                datos y, si está en asistencia, la información del servicio.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

export default AdminMapPage
