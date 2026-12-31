import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import LocationAddress from '../../components/maps/LocationAddress.jsx'
import MapLibreMap from '../../components/maps/MapLibreMap.jsx'
import Icon from '../../components/ui/Icon.jsx'
import openFreeMapProvider from '../../services/maps/openFreeMapProvider.js'
import {
  getOperatorActiveRequests,
  getOperatorSession,
  recordOperatorLocation,
  setOperatorAvailability,
  subscribeToOperatorRequests,
  updateOperatorRequestStatus,
} from '../../services/serviceRequestService.js'
import { signOutCustomer } from '../../services/authService.js'
import { supabaseClient } from '../../lib/supabaseClient.js'

const locationSendIntervalMs = 5000

const requestStatusLabels = {
  operator_assigned: 'Pendiente de aceptación',
  accepted: 'Aceptada',
  picked_up: 'Recogido',
  delivered: 'Entregado',
  operator_en_route: 'Operador en camino',
  operator_on_site: 'Operador en ubicación',
}

const requestStatusStyles = {
  accepted: 'bg-emerald-100 text-emerald-800',
  picked_up: 'bg-amber-100 text-amber-900',
  delivered: 'bg-red-100 text-red-800',
  operator_assigned: 'bg-blue-50 text-blue-800',
  operator_en_route: 'bg-blue-50 text-blue-800',
  operator_on_site: 'bg-blue-50 text-blue-800',
}

const nextRequestStatus = {
  operator_assigned: { status: 'accepted', label: 'Aceptar traslado' },
  accepted: { status: 'picked_up', label: 'Marcar como recogido' },
  picked_up: { status: 'delivered', label: 'Marcar como entregado' },
  delivered: { status: 'finalized', label: 'Finalizar asistencia' },
  operator_en_route: { status: 'picked_up', label: 'Marcar como recogido' },
  operator_on_site: { status: 'picked_up', label: 'Marcar como recogido' },
}

function OperatorPortalPage() {
  const watchIdRef = useRef(null)
  const positionRefreshIntervalRef = useRef(null)
  const positionRefreshPendingRef = useRef(false)
  const positionSendPendingRef = useRef(false)
  const sharingActiveRef = useRef(false)
  const availabilityUpdatedRef = useRef(false)
  const lastSentAtRef = useRef(0)
  const latestOperatorData = useRef(0)
  const [operator, setOperator] = useState(null)
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [sharing, setSharing] = useState(false)
  const [currentLocation, setCurrentLocation] = useState(null)
  const [gpsStatus, setGpsStatus] = useState('')
  const [error, setError] = useState('')
  const [updatingRequestId, setUpdatingRequestId] = useState('')

  const loadOperatorData = useCallback(async () => {
    const operatorData = await getOperatorSession()
    const activeRequests = await getOperatorActiveRequests(operatorData.id)
    return { operator: operatorData, requests: activeRequests }
  }, [])

  useEffect(() => {
    let active = true
    const requestId = ++latestOperatorData.current
    loadOperatorData()
      .then(({ operator: operatorData, requests: activeRequests }) => {
        if (!active || requestId !== latestOperatorData.current) return
        setOperator(operatorData)
        setRequests(activeRequests)
      })
      .catch((loadError) => {
        if (active && requestId === latestOperatorData.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudo cargar el portal de operador.',
          )
        }
      })
      .finally(() => {
        if (active && requestId === latestOperatorData.current) {
          setLoading(false)
        }
      })
    return () => {
      active = false
      latestOperatorData.current += 1
      sharingActiveRef.current = false
      positionSendPendingRef.current = false
      if (positionRefreshIntervalRef.current !== null) {
        window.clearInterval(positionRefreshIntervalRef.current)
        positionRefreshIntervalRef.current = null
      }
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current)
        watchIdRef.current = null
      }
    }
  }, [loadOperatorData])

  useEffect(() => {
    if (!operator) return undefined
    let active = true
    const refreshOperatorData = () => {
      const requestId = ++latestOperatorData.current
      loadOperatorData()
        .then(({ operator: operatorData, requests: activeRequests }) => {
          if (!active || requestId !== latestOperatorData.current) return
          setOperator(operatorData)
          setRequests(activeRequests)
        })
        .catch((loadError) => {
          if (active && requestId === latestOperatorData.current) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : 'No se pudo cargar el portal de operador.',
            )
          }
        })
    }
    const channel = subscribeToOperatorRequests(
      operator.id,
      refreshOperatorData,
    )
    const interval = window.setInterval(refreshOperatorData, 30000)
    return () => {
      active = false
      latestOperatorData.current += 1
      window.clearInterval(interval)
      supabaseClient?.removeChannel(channel)
    }
  }, [loadOperatorData, operator])

  async function shareLocation() {
    setError('')
    setGpsStatus('')
    if (!navigator.geolocation) {
      setError('Este navegador no ofrece geolocalización.')
      return
    }
    if (watchIdRef.current !== null || sharingActiveRef.current) return

    sharingActiveRef.current = true
    availabilityUpdatedRef.current = false
    try {
      await recordPositionOnce()
      if (!sharingActiveRef.current) return
      lastSentAtRef.current = performance.now()
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          submitPosition(position.coords, position.timestamp)
        },
        reportGpsError,
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      )
      positionRefreshIntervalRef.current = window.setInterval(
        refreshGpsPosition,
        locationSendIntervalMs,
      )
      setSharing(true)
    } catch (gpsError) {
      sharingActiveRef.current = false
      positionSendPendingRef.current = false
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current)
        watchIdRef.current = null
      }
      if (positionRefreshIntervalRef.current !== null) {
        window.clearInterval(positionRefreshIntervalRef.current)
        positionRefreshIntervalRef.current = null
      }
      setError(
        gpsError instanceof Error
          ? gpsError.message
          : 'No se pudo iniciar el GPS.',
      )
    }
  }

  function recordPositionOnce() {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        async         (position) => {
          try {
            await savePosition(position.coords, position.timestamp)
            resolve()
          } catch (gpsError) {
            reject(gpsError)
          }
        },
        (gpsError) => {
          reject(
            new Error(
              gpsError.code === gpsError.PERMISSION_DENIED
                ? 'No se concedió permiso para compartir GPS.'
                : 'No se pudo obtener GPS. Revisa el permiso de ubicación.',
            ),
          )
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      )
    })
  }

  async function savePosition(coords, observedAt) {
    try {
      await recordOperatorLocation(coords.latitude, coords.longitude, observedAt)
      setCurrentLocation([coords.longitude, coords.latitude])
      setGpsStatus(`GPS actualizado ${new Date().toLocaleTimeString('es-PA')}`)
      if (
        sharingActiveRef.current &&
        !availabilityUpdatedRef.current &&
        operator?.availability !== 'available' &&
        requests.length === 0
      ) {
        await setOperatorAvailability('available')
        availabilityUpdatedRef.current = true
        setOperator((current) => ({ ...current, availability: 'available' }))
      }
    } catch (gpsError) {
      setError(
        gpsError instanceof Error
          ? gpsError.message
          : 'No se pudo enviar la ubicación.',
      )
      throw gpsError
    }
  }

  async function submitPosition(coords, observedAt) {
    if (!sharingActiveRef.current || positionSendPendingRef.current) return
    const now = performance.now()
    if (now - lastSentAtRef.current < locationSendIntervalMs) return
    positionSendPendingRef.current = true
    try {
      await savePosition(coords, observedAt)
      lastSentAtRef.current = performance.now()
    } catch {
      // savePosition reports the failure; the next GPS poll retries it.
    } finally {
      positionSendPendingRef.current = false
    }
  }

  function refreshGpsPosition() {
    if (
      !sharingActiveRef.current ||
      positionRefreshPendingRef.current ||
      !navigator.geolocation
    ) {
      return
    }

    positionRefreshPendingRef.current = true
    navigator.geolocation.getCurrentPosition(
      (position) => {
        positionRefreshPendingRef.current = false
        submitPosition(position.coords, position.timestamp)
      },
      (gpsError) => {
        positionRefreshPendingRef.current = false
        if (sharingActiveRef.current) reportGpsError(gpsError)
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
  }

  function reportGpsError(gpsError) {
    if (!sharingActiveRef.current) return
    setError(
      gpsError.code === gpsError.PERMISSION_DENIED
        ? 'No se concedió permiso para compartir tu ubicación GPS.'
        : 'Se perdió la señal GPS. La unidad dejará de considerarse disponible si la ubicación queda desactualizada.',
    )
    setGpsStatus('Sin señal GPS actual')
  }

  async function stopSharing() {
    sharingActiveRef.current = false
    positionRefreshPendingRef.current = false
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    if (positionRefreshIntervalRef.current !== null) {
      window.clearInterval(positionRefreshIntervalRef.current)
      positionRefreshIntervalRef.current = null
    }
    setSharing(false)
    setGpsStatus('GPS detenido')
    try {
      const nextAvailability = requests.length ? 'out_of_service' : 'offline'
      await setOperatorAvailability(nextAvailability)
      setOperator((current) => ({
        ...current,
        availability: nextAvailability,
      }))
    } catch (availabilityError) {
      setError(
        availabilityError instanceof Error
          ? availabilityError.message
          : 'El GPS se detuvo, pero no se pudo actualizar la disponibilidad.',
      )
    }
  }

  async function signOut() {
    if (requests.length > 0) {
      setError('Finaliza la asistencia asignada antes de cerrar sesión.')
      return
    }
    await stopSharing()
    await signOutCustomer()
  }

  async function advanceRequest(request) {
    const transition = nextRequestStatus[request.status]
    if (!transition) return

    setUpdatingRequestId(request.id)
    setError('')
    try {
      await updateOperatorRequestStatus(request.id, transition.status)
      await loadOperatorData()
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'No se pudo actualizar el estado de la asistencia.',
      )
    } finally {
      setUpdatingRequestId('')
    }
  }

  const activeRequest = requests[0]
  const requestLocation =
    activeRequest?.pickup_longitude !== null &&
    activeRequest?.pickup_latitude !== null
      ? [activeRequest.pickup_longitude, activeRequest.pickup_latitude]
      : [-79.5199, 8.9824]
  const destinationLocation =
    activeRequest?.destination_longitude != null &&
    activeRequest?.destination_latitude != null
      ? [
          activeRequest.destination_longitude,
          activeRequest.destination_latitude,
        ]
      : null

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link aria-label="Radhames Car Services, inicio" className="inline-flex" to="/">
            <BrandLogo />
          </Link>
          <button
            className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            onClick={signOut}
            type="button"
          >
            Cerrar sesión
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-9 sm:px-8">
        <p className="section-eyebrow">Portal de operador</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
          {operator ? `Hola, ${operator.full_name}` : 'Ubicación de servicio'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Comparte GPS únicamente mientras tengas la página abierta. Este portal
          no transmite en segundo plano; las ubicaciones antiguas no se muestran
          como disponibilidad actual.
        </p>

        {error && (
          <p
            aria-live="polite"
            className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            {error}
          </p>
        )}
        {loading ? (
          <p className="mt-6 text-sm text-slate-500">Cargando operador...</p>
        ) : operator ? (
          <>
            <section className="mt-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-950">
                  Estado: {operator.availability}
                </p>
                <p aria-live="polite" className="mt-1 text-xs text-slate-500">
                  {gpsStatus || 'La ubicación no se comparte hasta que lo autorices.'}
                </p>
              </div>
              {sharing ? (
                <button
                  className="min-h-11 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={requests.length > 0}
                  onClick={stopSharing}
                  type="button"
                  title={
                    requests.length > 0
                      ? 'Mantén GPS activo hasta completar el servicio asignado.'
                      : undefined
                  }
                >
                  {requests.length > 0
                    ? 'GPS activo durante el servicio'
                    : 'Dejar de compartir GPS'}
                </button>
              ) : (
                <button
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900"
                  onClick={shareLocation}
                  type="button"
                >
                  <Icon className="size-4" name="map-pin" />
                  Compartir GPS
                </button>
              )}
            </section>

            <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold text-slate-950">Servicios asignados</h2>
              {requests.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No tienes servicios activos asignados.
                </p>
              ) : (
                <div className="mt-4 space-y-4">
                  {requests.map((request) => {
                    const requestDestinationLocation =
                      request.destination_longitude != null &&
                      request.destination_latitude != null
                        ? [
                            request.destination_longitude,
                            request.destination_latitude,
                          ]
                        : null
                    return (
                      <article
                        className="rounded-xl border border-slate-200 p-4"
                        key={request.id}
                      >
                      <h3 className="font-semibold text-slate-900">
                        {request.request_number}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        Contacto del cliente: {request.customer_phone}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        Vehículo:{' '}
                        {[request.vehicle_make, request.vehicle_model, request.vehicle_plate]
                          .filter(Boolean)
                          .join(' · ') || 'No indicado'}
                      </p>
                      <LocationAddress
                        address={request.pickup_address}
                        district={request.pickup_district}
                        fallback="Ubicación GPS del cliente"
                        label="Recogida"
                        latitude={request.pickup_latitude}
                        longitude={request.pickup_longitude}
                        province={request.pickup_province}
                      />
                      {(request.destination_address || requestDestinationLocation) && (
                        <LocationAddress
                          address={request.destination_address}
                          fallback="Ubicación GPS del destino"
                          label="Destino"
                          latitude={request.destination_latitude}
                          longitude={request.destination_longitude}
                        />
                      )}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            requestStatusStyles[request.status] ||
                            'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {requestStatusLabels[request.status] || request.status}
                        </span>
                        {nextRequestStatus[request.status] && (
                          <button
                            className="min-h-10 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60"
                            disabled={updatingRequestId === request.id}
                            onClick={() => advanceRequest(request)}
                            type="button"
                          >
                            {updatingRequestId === request.id
                              ? 'Actualizando...'
                              : nextRequestStatus[request.status].label}
                          </button>
                        )}
                      </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            {activeRequest && (
              <div className="mt-6 h-80 overflow-hidden rounded-2xl border border-slate-200 bg-white p-3">
                <MapLibreMap
                  center={requestLocation}
                  marker={activeRequest.pickup_longitude ? requestLocation : null}
                  markers={[
                    ...(currentLocation
                      ? [
                          {
                            id: 'operator-current-location',
                            label: 'Tu ubicación GPS actual',
                            color: '#15803d',
                            coordinates: currentLocation,
                          },
                        ]
                      : []),
                    ...(destinationLocation
                      ? [
                          {
                            id: 'service-destination',
                            label: 'Destino del traslado',
                            color: '#ea580c',
                            coordinates: destinationLocation,
                          },
                        ]
                      : []),
                  ]}
                  provider={openFreeMapProvider}
                  zoom={12}
                />
              </div>
            )}
          </>
        ) : null}
      </main>
    </div>
  )
}

export default OperatorPortalPage
