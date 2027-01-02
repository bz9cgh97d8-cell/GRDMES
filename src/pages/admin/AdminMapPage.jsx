import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import LocationAddress from '../../components/maps/LocationAddress.jsx'
import MapLibreMap from '../../components/maps/MapLibreMap.jsx'
import Icon from '../../components/ui/Icon.jsx'
import openFreeMapProvider from '../../services/maps/openFreeMapProvider.js'
import {
  getAdminOperators,
  getAdminTowRequests,
  getOperatorEta,
  subscribeToAdminOperatorGps,
  subscribeToAdminTowRequests,
} from '../../services/serviceRequestService.js'
import {
  getGpsSignalColor,
  getGpsSignalLabel,
  getGpsSignalReason,
  getOperatorGpsSignal,
} from '../../services/operatorGpsStatus.js'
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
const availabilityLabels = {
  available: 'Disponible',
  busy: 'En asistencia',
  offline: 'No disponible',
  out_of_service: 'Fuera de servicio',
}

function AdminMapPage() {
  const [operators, setOperators] = useState([])
  const [requests, setRequests] = useState([])
  const [selectedOperatorId, setSelectedOperatorId] = useState('')
  const [selectedOperatorFocusCoordinates, setSelectedOperatorFocusCoordinates] =
    useState(null)
  const [mapViewportInteracted, setMapViewportInteracted] = useState(false)
  const [routeState, setRouteState] = useState({
    requestId: null,
    data: null,
    error: '',
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [realtimeStatus, setRealtimeStatus] = useState({
    gps: false,
    requests: false,
  })
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const latestMapRequest = useRef(0)
  const lastLoggedGpsSignals = useRef(new Map())
  const operatorsById = useRef(new Map())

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
      operatorsById.current = new Map(
        nextOperators.map((operator) => [operator.id, operator]),
      )
      setRequests(nextRequests)
      setError('')
      if (import.meta.env.DEV) {
        console.info('[GPS panel] datos recibidos', {
          receivedAt: new Date().toISOString(),
          operatorCount: nextOperators.length,
        })
      }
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
    const applyOperatorChange = (payload) => {
      const nextOperator = payload?.new
      if (payload?.eventType !== 'UPDATE' || !nextOperator?.id) {
        refreshMapData()
        return
      }
      const previousOperator = operatorsById.current.get(nextOperator.id)
      if (!previousOperator) {
        refreshMapData()
        return
      }
      latestMapRequest.current += 1
      const updatedOperator = { ...previousOperator, ...nextOperator }
      operatorsById.current.set(nextOperator.id, updatedOperator)
      setOperators((current) =>
        current.map((operator) =>
          operator.id === nextOperator.id ? updatedOperator : operator,
        ),
      )
      setCurrentTime(Date.now())
    }

    const initialRequestId = ++latestMapRequest.current
    loadMapData()
      .then((data) => applyMapData(initialRequestId, data))
      .catch((loadError) => applyLoadError(initialRequestId, loadError))
      .finally(() => finishLoad(initialRequestId))

    const gpsChannel = subscribeToAdminOperatorGps(
      applyOperatorChange,
      (status) => {
        if (active) {
          if (import.meta.env.DEV) {
            console.info('[GPS panel] estado del canal Realtime GPS.', {
              status,
              changedAt: new Date().toISOString(),
            })
          }
          setRealtimeStatus((current) => ({
            ...current,
            gps: status === 'SUBSCRIBED',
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
      5000,
    )
    window.addEventListener('online', refreshMapData)

    return () => {
      active = false
      latestMapRequest.current += 1
      window.removeEventListener('online', refreshMapData)
      window.clearInterval(refreshInterval)
      window.clearInterval(freshnessInterval)
      supabaseClient?.removeChannel(gpsChannel)
      supabaseClient?.removeChannel(requestChannel)
    }
  }, [loadMapData])

  const locatedOperators = useMemo(
    () =>
      operators.filter(
        (operator) =>
          Number.isFinite(operator.current_latitude) &&
          Number.isFinite(operator.current_longitude) &&
          (['available', 'busy'].includes(operator.availability) ||
            getOperatorGpsSignal(operator, currentTime) !== 'stale'),
      ),
    [currentTime, operators],
  )
  const connectedOperators = locatedOperators.filter(
    (operator) => getOperatorGpsSignal(operator, currentTime) !== 'stale',
  )
  const gpsSignalCounts = locatedOperators.reduce(
    (counts, operator) => {
      counts[getOperatorGpsSignal(operator, currentTime)] += 1
      return counts
    },
    { active: 0, delayed: 0, stale: 0, 'gps-disabled': 0 },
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
  const selectedRequests = selectedOperator
    ? activeRequests.filter(
        (request) => request.assigned_operator_id === selectedOperatorId,
      )
    : []
  const selectedRequest = selectedRequests[0] || null
  const selectedRequestMapId = selectedRequest?.id
  const selectedPickupLongitude = selectedRequest?.pickup_longitude
  const selectedPickupLatitude = selectedRequest?.pickup_latitude
  const selectedDestinationLongitude = selectedRequest?.destination_longitude
  const selectedDestinationLatitude = selectedRequest?.destination_latitude
  const selectedAssistanceCoordinates = []
  if (selectedOperatorFocusCoordinates && selectedRequestMapId) {
    selectedAssistanceCoordinates.push(selectedOperatorFocusCoordinates)
    if (
      Number.isFinite(selectedPickupLongitude) &&
      Number.isFinite(selectedPickupLatitude)
    ) {
      selectedAssistanceCoordinates.push([
        selectedPickupLongitude,
        selectedPickupLatitude,
      ])
    }
    if (
      Number.isFinite(selectedDestinationLongitude) &&
      Number.isFinite(selectedDestinationLatitude)
    ) {
      selectedAssistanceCoordinates.push([
        selectedDestinationLongitude,
        selectedDestinationLatitude,
      ])
    }
  }

  const selectOperator = (operatorId) => {
    const operator = locatedOperators.find((item) => item.id === operatorId)
    setSelectedOperatorFocusCoordinates(
      operator
        ? [operator.current_longitude, operator.current_latitude]
        : null,
    )
    setMapViewportInteracted(false)
    setSelectedOperatorId(operatorId)
  }

  useEffect(() => {
    if (!import.meta.env.DEV) return
    for (const operator of locatedOperators) {
      const signal = getOperatorGpsSignal(operator, currentTime)
      if (lastLoggedGpsSignals.current.get(operator.id) === signal) continue
      lastLoggedGpsSignals.current.set(operator.id, signal)
      console.info('[GPS panel] cambió el indicador', {
        operatorId: operator.id,
        signal,
        reason: getGpsSignalReason(operator, currentTime),
        heartbeatAgeMs: Number.isFinite(Date.parse(operator.last_heartbeat_at || ''))
          ? currentTime - Date.parse(operator.last_heartbeat_at)
          : null,
        gpsActive: operator.gps_active,
        lastLocationReceivedAt: operator.last_seen_at,
        lastHeartbeatAt: operator.last_heartbeat_at,
        lastLocationAt: operator.last_location_at,
        receivedAt: new Date().toISOString(),
      })
    }
  }, [currentTime, locatedOperators])

  const mapMarkers = [
    ...locatedOperators.map((operator) => {
        const signal = getOperatorGpsSignal(operator, currentTime)
        return {
          id: `operator:${operator.id}`,
          label: `${operator.full_name} · ${availabilityLabels[operator.availability] || 'No disponible'} · ${getGpsSignalLabel(signal)}`,
          color: getGpsSignalColor(signal),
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
  const fitCoordinates =
    routeResult?.status === 'available'
      ? [
          ...(selectedOperatorFocusCoordinates
            ? [selectedOperatorFocusCoordinates]
            : []),
          ...routeResult.legs.operatorToPickup.geometry.coordinates,
          ...routeResult.legs.pickupToDestination.geometry.coordinates,
        ]
      : selectedAssistanceCoordinates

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
              {[
                ['active', 'activo'],
                ['delayed', 'retrasado'],
                ['stale', 'desactualizado'],
                ['gps-disabled', 'GPS desactivado'],
              ].map(([signal, label]) => (
                <span className="inline-flex items-center gap-1.5" key={signal}>
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: getGpsSignalColor(signal) }}
                  />
                  {gpsSignalCounts[signal]} {label}
                </span>
              ))}
            </div>
          </div>
          <div className="h-[min(68vh,720px)] min-h-[430px]">
            <MapLibreMap
              followCenter={!mapViewportInteracted}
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
              fitCoordinates={fitCoordinates}
              markers={mapMarkers}
              onUserMapInteraction={() => setMapViewportInteracted(true)}
              onMarkerSelect={(markerId) => {
                if (markerId.startsWith('operator:')) {
                  selectOperator(markerId.slice('operator:'.length))
                }
              }}
              provider={openFreeMapProvider}
              routeLegs={routeLegs}
              zoom={selectedOperator || routeResult?.status === 'available' ? 14 : 10}
            />
          </div>
        </section>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-950">
                  Operadores conectados
                </h2>
              </div>
              <Icon className="text-blue-800" name="tow" />
            </div>
            {connectedOperators.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                No hay operadores conectados con una ubicación disponible.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {connectedOperators.map((operator) => {
                  const signal = getOperatorGpsSignal(operator, currentTime)
                  const availabilityLabel =
                    availabilityLabels[operator.availability] ||
                    'No disponible'
                  return (
                    <li key={operator.id}>
                      <button
                        className={`flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition ${
                          selectedOperatorId === operator.id
                            ? 'border-red-400 bg-red-950/50'
                            : 'border-slate-200 hover:bg-white/10'
                        }`}
                        onClick={() => selectOperator(operator.id)}
                        type="button"
                      >
                        <span
                          className="grid size-9 shrink-0 place-items-center rounded-full text-white"
                          style={{
                            backgroundColor: getGpsSignalColor(signal),
                          }}
                        >
                          <Icon className="size-5" name="tow" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900">
                            {operator.full_name}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-600">
                            {getGpsSignalLabel(signal)} · {availabilityLabel}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {selectedOperator && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-950">
                Detalle del operador
              </h2>
              <div className="mt-3 space-y-2 text-sm">
                <p className="font-medium text-slate-900">{selectedOperator.full_name}</p>
                <p className="text-slate-600">{selectedOperator.phone}</p>
                <p className="text-slate-600">{selectedOperator.email}</p>
                <p className="text-slate-600">
                  Estado operativo:{' '}
                  {availabilityLabels[selectedOperator.availability] ||
                    'No disponible'}
                  {' · '}
                  {[selectedOperator.district, selectedOperator.province]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                <p
                  style={{
                    color: getGpsSignalColor(
                      getOperatorGpsSignal(selectedOperator, currentTime),
                    ),
                  }}
                >
                  Estado GPS:{' '}
                  {getGpsSignalLabel(
                    getOperatorGpsSignal(selectedOperator, currentTime),
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {selectedOperator.last_heartbeat_at
                    ? `Última señal confirmada: ${new Date(selectedOperator.last_heartbeat_at).toLocaleTimeString('es-PA')}`
                    : 'Sin registro de actividad confirmada'}
                </p>
                <p className="text-xs text-slate-500">
                  {selectedOperator.last_location_at
                    ? `Última lectura GPS: ${new Date(selectedOperator.last_location_at).toLocaleTimeString('es-PA')}`
                    : 'Sin registro de lectura GPS'}
                </p>
                {selectedRequests.length > 0 && (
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
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}

export default AdminMapPage
