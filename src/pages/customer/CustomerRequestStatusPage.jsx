import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CustomerPortalHeader from '../../components/customer/CustomerPortalHeader.jsx'
import Icon from '../../components/ui/Icon.jsx'
import MapLibreMap from '../../components/maps/MapLibreMap.jsx'
import useAuth from '../../contexts/useAuth.js'
import { supabaseClient } from '../../lib/supabaseClient.js'
import openFreeMapProvider from '../../services/maps/openFreeMapProvider.js'
import {
  getCustomerTowRequest,
  getOperatorEta,
  getRequestOperatorLocation,
  subscribeToCustomerTowRequests,
  subscribeToRequestTracking,
} from '../../services/serviceRequestService.js'
import requestStatusLabels from './requestStatusLabels.js'

const trackingStatuses = new Set([
  'operator_assigned',
  'accepted',
  'picked_up',
  'delivered',
  'operator_en_route',
  'operator_on_site',
])
const currencyFormatter = new Intl.NumberFormat('es-PA', {
  style: 'currency',
  currency: 'USD',
})
const closedStatuses = new Set(['completed', 'finalized', 'cancelled'])

const etaUnavailableMessages = {
  operator_not_assigned: 'El operador todavía no ha sido asignado.',
  pickup_location_missing:
    'La solicitud no tiene una ubicación de recogida registrada.',
  operator_location_missing: 'Esperando la primera ubicación GPS del operador.',
  operator_location_stale:
    'La ubicación GPS del operador está desactualizada; se actualizará la estimación cuando vuelva a compartirla.',
  provider_unconfigured:
    'La estimación por carretera y tráfico en vivo aún no está configurada. No mostraremos una distancia o un tiempo inventados.',
  routing_provider_error:
    'No se pudo consultar el tráfico y la ruta en este momento. Se volverá a intentar.',
  route_not_found: 'No se encontró una ruta vial para esta asistencia.',
  service_not_active: 'La asistencia ya no está activa.',
}

function getTrafficMessage(delaySeconds) {
  if (typeof delaySeconds !== 'number') {
    return 'El proveedor no reportó demora de tráfico para esta ruta; la duración puede variar.'
  }
  if (delaySeconds >= 60) {
    return `El tráfico actual añade aproximadamente ${Math.ceil(
      delaySeconds / 60,
    )} min a la ruta.`
  }
  if (delaySeconds > 0) {
    return 'El proveedor estima menos de un minuto de demora por tráfico.'
  }
  return 'El proveedor no detecta demora adicional por tráfico en esta ruta.'
}

function CustomerRequestStatusPage() {
  const { session } = useAuth()
  const { requestId } = useParams()
  const customerId = session.user.id
  const [request, setRequest] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [locationState, setLocationState] = useState({
    data: null,
    error: '',
    requestId: null,
  })
  const [etaState, setEtaState] = useState({
    data: null,
    error: '',
    requestId: null,
  })
  const [currentTime, setCurrentTime] = useState(0)
  const latestRequest = useRef(0)
  const trackingRequestId =
    request?.assigned_operator_id && trackingStatuses.has(request.status)
      ? request.id
      : null

  useEffect(() => {
    let active = true
    const applyRequest = (requestSequence, nextRequest) => {
      if (!active || requestSequence !== latestRequest.current) return
      setRequest(nextRequest)
      setError('')
    }
    const applyLoadError = (requestSequence, loadError) => {
      if (!active || requestSequence !== latestRequest.current) return
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudo cargar el estado de la solicitud.',
      )
    }
    const finishLoad = (requestSequence) => {
      if (active && requestSequence === latestRequest.current) {
        setLoading(false)
      }
    }
    const refreshRequest = () => {
      const requestSequence = ++latestRequest.current
      getCustomerTowRequest(customerId, requestId)
        .then((nextRequest) => applyRequest(requestSequence, nextRequest))
        .catch((loadError) => applyLoadError(requestSequence, loadError))
        .finally(() => finishLoad(requestSequence))
    }

    const initialRequestSequence = ++latestRequest.current
    getCustomerTowRequest(customerId, requestId)
      .then((nextRequest) => applyRequest(initialRequestSequence, nextRequest))
      .catch((loadError) =>
        applyLoadError(initialRequestSequence, loadError),
      )
      .finally(() => finishLoad(initialRequestSequence))

    const channel = supabaseClient
      ? subscribeToCustomerTowRequests(customerId, refreshRequest)
      : null
    const interval = window.setInterval(refreshRequest, 30000)

    return () => {
      active = false
      latestRequest.current += 1
      window.clearInterval(interval)
      if (channel) supabaseClient?.removeChannel(channel)
    }
  }, [customerId, requestId])

  useEffect(() => {
    if (!trackingRequestId) return undefined

    let active = true
    const refreshLocation = () => {
      getRequestOperatorLocation(trackingRequestId)
        .then((data) => {
          if (active) {
            setCurrentTime(Date.now())
            setLocationState({
              data,
              error: '',
              requestId: trackingRequestId,
            })
          }
        })
        .catch((locationError) => {
          if (active) {
            setLocationState({
              data: null,
              error:
                locationError instanceof Error
                  ? locationError.message
                  : 'No se pudo consultar la ubicación del operador.',
              requestId: trackingRequestId,
            })
          }
        })
    }
    const refreshEta = () => {
      getOperatorEta(trackingRequestId)
        .then((data) => {
          if (active) {
            setEtaState({
              data,
              error: '',
              requestId: trackingRequestId,
            })
          }
        })
        .catch((etaError) => {
          if (active) {
            setEtaState({
              data: null,
              error:
                etaError instanceof Error
                  ? etaError.message
                  : 'No se pudo consultar la llegada estimada.',
              requestId: trackingRequestId,
            })
          }
        })
    }

    refreshLocation()
    refreshEta()
    const channel = supabaseClient
      ? subscribeToRequestTracking(trackingRequestId, refreshLocation)
      : null
    const interval = window.setInterval(() => {
      refreshLocation()
      refreshEta()
    }, 30000)

    return () => {
      active = false
      window.clearInterval(interval)
      if (channel) supabaseClient?.removeChannel(channel)
    }
  }, [trackingRequestId])

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])

  const currentLocationState =
    locationState.requestId === request?.id ? locationState : null
  const currentEtaState =
    etaState.requestId === request?.id ? etaState : null
  const eta = currentEtaState?.data
  const operatorLocation = currentLocationState?.data ?? null
  const operatorLocationError = currentLocationState?.error ?? ''
  const observedAt = operatorLocation
    ? new Date(operatorLocation.observed_at).getTime()
    : 0
  const visibleOperatorLocation =
    operatorLocation &&
    currentTime - observedAt >= 0 &&
    currentTime - observedAt < 2 * 60 * 1000
      ? [operatorLocation.longitude, operatorLocation.latitude]
      : null

  return (
    <div className="min-h-screen bg-slate-50">
      <CustomerPortalHeader />

      <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
        <p className="section-eyebrow">Seguimiento</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
          Estado de la solicitud
        </h1>

        {error && (
          <p
            aria-live="polite"
            className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            {error}
          </p>
        )}

        {loading ? (
          <p className="mt-8 text-sm text-slate-500">
            Cargando el estado de tu solicitud...
          </p>
        ) : request ? (
          <>
            <section
              aria-live="polite"
              className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8"
            >
              <p className="text-sm font-medium text-slate-500">
                Solicitud {request.request_number}
              </p>
              <div className="mt-5 flex items-start gap-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-full bg-blue-50 text-blue-800">
                  <Icon name="tow" />
                </span>
                <div>
                  <p className="text-sm text-slate-500">Estado actual</p>
                  <p className="mt-1 text-xl font-semibold text-slate-950">
                    {requestStatusLabels[request.status] || request.status}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    Actualizado{' '}
                    {new Date(request.updated_at).toLocaleString('es-PA')}
                  </p>
                  {request.quoted_total_amount != null && (
                    <p className="mt-3 text-sm font-semibold text-slate-800">
                      Tarifa estimada:{' '}
                      {currencyFormatter.format(
                        Number(request.quoted_total_amount),
                      )}
                      {Number(request.extra_distance_km) > 0 &&
                        ` (incluye ${request.extra_distance_km} km adicionales)`}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {!trackingRequestId && (
              <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
                <h2 className="font-semibold text-slate-950">
                  Distancia y llegada estimada del operador
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {closedStatuses.has(request.status)
                    ? 'La asistencia está cerrada y ya no tiene una llegada estimada activa.'
                    : 'Cuando se asigne una grúa y comparta su ubicación GPS reciente, verás aquí la distancia por carretera y el tiempo estimado con el tráfico actual.'}
                </p>
              </section>
            )}

            {trackingRequestId && (
              <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
                <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
                  <h2 className="font-semibold text-slate-950">
                    Distancia y llegada estimada
                  </h2>
                  {currentEtaState?.error ? (
                    <p className="mt-2 text-sm text-red-700">
                      {currentEtaState.error}
                    </p>
                  ) : eta?.status === 'available' ? (
                    <>
                      <div className="mt-4 grid gap-4 sm:grid-cols-3">
                        <EtaMetric
                          label="Distancia por carretera"
                          value={`${eta.distanceKm.toFixed(1)} km`}
                        />
                        <EtaMetric
                          label="Tiempo estimado"
                          value={`${eta.etaMinutes} min`}
                        />
                        <EtaMetric
                          label="Llegada aproximada"
                          value={new Date(eta.estimatedArrivalAt).toLocaleTimeString(
                            'es-PA',
                            { hour: '2-digit', minute: '2-digit' },
                          )}
                        />
                      </div>
                      <p className="mt-3 text-xs leading-5 text-slate-600">
                        {getTrafficMessage(eta.trafficDelaySeconds)} Puede variar
                        por cambios en la vía.
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        GPS del operador actualizado{' '}
                        {new Date(eta.operatorLocationObservedAt).toLocaleTimeString(
                          'es-PA',
                        )}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Ruta y tráfico: TomTom.
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-slate-600">
                      {etaUnavailableMessages[eta?.reason] ||
                        'Calculando ruta y condiciones de tráfico...'}
                    </p>
                  )}
                </div>

                <h2 className="mt-5 font-semibold text-slate-950">
                  Ubicación del operador
                </h2>
                {operatorLocationError ? (
                  <p className="mt-3 text-sm text-red-700">
                    {operatorLocationError}
                  </p>
                ) : visibleOperatorLocation ? (
                  <>
                    <p className="mt-2 text-sm text-emerald-800">
                      Posición autorizada actualizada{' '}
                      {new Date(operatorLocation.observed_at).toLocaleTimeString(
                        'es-PA',
                      )}
                    </p>
                    <div className="mt-4 h-72 overflow-hidden rounded-xl border border-slate-200">
                      <MapLibreMap
                        center={visibleOperatorLocation}
                        marker={visibleOperatorLocation}
                        provider={openFreeMapProvider}
                        zoom={14}
                      />
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-slate-500">
                    {operatorLocation
                      ? 'La ubicación GPS está desactualizada y no se muestra.'
                      : 'Aún no hay una ubicación GPS reciente del operador.'}
                  </p>
                )}
              </section>
            )}
          </>
        ) : !error ? (
          <p className="mt-8 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            No se encontró esta solicitud en tu cuenta.
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            to="/dashboard/solicitudes"
          >
            Mis solicitudes
          </Link>
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white transition hover:bg-blue-900"
            to="/dashboard/solicitar"
          >
            <Icon className="size-4" name="tow" />
            Solicitar otra asistencia
          </Link>
        </div>
      </main>
    </div>
  )
}

function EtaMetric({ label, value }) {
  return (
    <div>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-950">{value}</p>
    </div>
  )
}

export default CustomerRequestStatusPage
