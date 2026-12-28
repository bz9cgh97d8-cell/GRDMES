import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../components/ui/Icon.jsx'
import LocationAddress from '../../components/maps/LocationAddress.jsx'
import useAuth from '../../contexts/useAuth.js'
import {
  getAdminRequestLookups,
  getAdminTowRequests,
  subscribeToAdminTowRequests,
  updateTowRequest,
} from '../../services/serviceRequestService.js'

const statusLabels = {
  received: 'Solicitud recibida',
  pending_assignment: 'Pendiente de asignación',
  operator_assigned: 'Pendiente de aceptación',
  accepted: 'Aceptada',
  picked_up: 'Recogido',
  delivered: 'Entregado',
  finalized: 'Finalizado',
  operator_en_route: 'Operador en camino',
  operator_on_site: 'Operador en ubicación',
  completed: 'Completado',
  cancelled: 'Cancelado',
}

const statusStyles = {
  accepted: 'bg-emerald-100 text-emerald-800',
  picked_up: 'bg-amber-100 text-amber-900',
  delivered: 'bg-red-100 text-red-800',
  finalized: 'bg-slate-200 text-slate-700',
  cancelled: 'bg-rose-100 text-rose-800',
  completed: 'bg-slate-200 text-slate-700',
  operator_assigned: 'bg-blue-50 text-blue-800',
  operator_en_route: 'bg-blue-50 text-blue-800',
  operator_on_site: 'bg-blue-50 text-blue-800',
  received: 'bg-blue-50 text-blue-800',
  pending_assignment: 'bg-amber-50 text-amber-800',
}

const closedStatuses = new Set(['completed', 'finalized', 'cancelled'])
const manuallyAssignableStatuses = new Set(['received', 'pending_assignment'])
const operatorGpsMaxAgeMs = 2 * 60 * 1000
const currencyFormatter = new Intl.NumberFormat('es-PA', {
  style: 'currency',
  currency: 'USD',
})

function isOperatorDispatchEligible(operator, now) {
  const lastSeenAt = new Date(operator.last_seen_at || '').getTime()
  const gpsAge = now - lastSeenAt
  return (
    operator.availability === 'available' &&
    Number.isFinite(lastSeenAt) &&
    gpsAge >= 0 &&
    gpsAge < operatorGpsMaxAgeMs &&
    Number.isFinite(operator.current_latitude) &&
    Number.isFinite(operator.current_longitude) &&
    operator.operator_vehicles?.some(
      (vehicle) => vehicle.vehicle_type === 'tow_truck',
    )
  )
}

const statusOptions = [
  'received',
  'pending_assignment',
  'operator_assigned',
  'accepted',
  'picked_up',
  'delivered',
  'finalized',
  'operator_en_route',
  'operator_on_site',
  'completed',
  'cancelled',
]

function AdminRequestsPage() {
  const { session } = useAuth()
  const role = session.user.app_metadata?.admin_role || 'owner'
  const canDispatch = ['owner', 'admin', 'dispatcher'].includes(role)
  const [requests, setRequests] = useState([])
  const [profiles, setProfiles] = useState([])
  const [operators, setOperators] = useState([])
  const [selectedOperatorIds, setSelectedOperatorIds] = useState({})
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyRequestId, setBusyRequestId] = useState('')
  const [cancellationReasons, setCancellationReasons] = useState({})
  const latestRequest = useRef(0)

  useEffect(() => {
    const interval = window.setInterval(
      () => setCurrentTime(Date.now()),
      15000,
    )
    return () => window.clearInterval(interval)
  }, [])

  const loadRequests = useCallback(async () => {
    const nextRequests = await getAdminTowRequests()
    const lookups = await getAdminRequestLookups([
      ...new Set(nextRequests.map((request) => request.customer_id)),
    ])
    return { nextRequests, lookups }
  }, [])

  const refreshRequests = useCallback(
    async (isActive = () => true) => {
      const requestSequence = ++latestRequest.current
      try {
        const { nextRequests, lookups } = await loadRequests()
        if (!isActive() || requestSequence !== latestRequest.current) return
        setRequests(nextRequests)
        setProfiles(lookups.profiles)
        setOperators(lookups.operators)
        setError('')
      } catch (loadError) {
        if (isActive() && requestSequence === latestRequest.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las solicitudes.',
          )
        }
      } finally {
        if (isActive() && requestSequence === latestRequest.current) {
          setLoading(false)
        }
      }
    },
    [loadRequests],
  )

  useEffect(() => {
    let active = true
    const initialRequestSequence = ++latestRequest.current
    loadRequests()
      .then(({ nextRequests, lookups }) => {
        if (!active || initialRequestSequence !== latestRequest.current) return
        setRequests(nextRequests)
        setProfiles(lookups.profiles)
        setOperators(lookups.operators)
        setError('')
      })
      .catch((loadError) => {
        if (active && initialRequestSequence === latestRequest.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las solicitudes.',
          )
        }
      })
      .finally(() => {
        if (active && initialRequestSequence === latestRequest.current) {
          setLoading(false)
        }
      })

    const refreshIfActive = () => {
      const requestSequence = ++latestRequest.current
      loadRequests()
        .then(({ nextRequests, lookups }) => {
          if (!active || requestSequence !== latestRequest.current) return
          setRequests(nextRequests)
          setProfiles(lookups.profiles)
          setOperators(lookups.operators)
          setError('')
        })
        .catch((loadError) => {
          if (active && requestSequence === latestRequest.current) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : 'No se pudieron cargar las solicitudes.',
            )
          }
        })
        .finally(() => {
          if (active && requestSequence === latestRequest.current) {
            setLoading(false)
          }
        })
    }
    const channel = subscribeToAdminTowRequests(refreshIfActive)
    const interval = window.setInterval(refreshIfActive, 30000)
    return () => {
      active = false
      latestRequest.current += 1
      window.clearInterval(interval)
      channel.unsubscribe()
    }
  }, [loadRequests])

  const visibleRequests = useMemo(
    () =>
      filter === 'all'
        ? requests
        : requests.filter((request) => request.status === filter),
    [filter, requests],
  )
  const profileById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile])),
    [profiles],
  )
  const operatorById = useMemo(
    () => new Map(operators.map((operator) => [operator.id, operator])),
    [operators],
  )
  const assignableOperators = useMemo(
    () =>
      operators.filter((operator) =>
        isOperatorDispatchEligible(operator, currentTime),
      ),
    [currentTime, operators],
  )

  async function runUpdate(request, updates) {
    setBusyRequestId(request.id)
    setError('')
    setNotice('')

    try {
      await updateTowRequest({ requestId: request.id, ...updates })
      if (updates.operatorId) {
        const operatorName =
          operatorById.get(updates.operatorId)?.full_name || 'el operador'
        setSelectedOperatorIds((current) => ({
          ...current,
          [request.id]: '',
        }))
        setNotice(
          `La solicitud ${request.request_number} se asignó a ${operatorName}.`,
        )
      } else {
        setNotice(`La solicitud ${request.request_number} se actualizó.`)
      }
      await refreshRequests()
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'No se pudo actualizar la solicitud.',
      )
    } finally {
      setBusyRequestId('')
    }
  }

  function cancelRequest(request) {
    const cancellationReason = cancellationReasons[request.id] ?? ''
    if (!cancellationReason.trim()) {
      setError('Registra el motivo antes de cancelar una solicitud.')
      return
    }
    runUpdate(request, { cancellationReason, status: 'cancelled' })
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Despacho</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            Solicitudes de grúa
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            El operador actualiza las etapas de cada asistencia.
          </p>
        </div>
        <button
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          onClick={() => refreshRequests()}
          type="button"
        >
          <Icon className="size-4" name="refresh" />
          Actualizar
        </button>
      </div>

      {error && <Alert message={error} />}
      {notice && <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <label className="block text-xs font-semibold text-slate-700">
          Estado
          <select
            className="auth-input min-w-56"
            onChange={(event) => setFilter(event.target.value)}
            value={filter}
          >
            <option value="all">Todos los estados</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {statusLabels[status]}
              </option>
            ))}
          </select>
        </label>
        <p className="pb-3 text-sm text-slate-500">
          {visibleRequests.length} solicitud{visibleRequests.length === 1 ? '' : 'es'}
        </p>
      </div>

      {loading ? (
        <p className="mt-8 text-sm text-slate-500">Cargando solicitudes...</p>
      ) : visibleRequests.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center text-sm text-slate-500">
          No hay solicitudes{filter === 'all' ? '' : ` con estado “${statusLabels[filter]}”`}.
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {visibleRequests.map((request) => {
            const customer = profileById.get(request.customer_id)
            const assignedOperator = operatorById.get(request.assigned_operator_id)
            const canManuallyAssign =
              canDispatch &&
              !request.assigned_operator_id &&
              manuallyAssignableStatuses.has(request.status)
            const acceptingOperator =
              operators.find((operator) => operator.user_id === request.accepted_by) ||
              assignedOperator

            return (
              <article
                className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
                key={request.id}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-lg font-semibold text-slate-950">
                        {request.request_number}
                      </h2>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          statusStyles[request.status] || 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {statusLabels[request.status] || request.status}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-700">
                      {customer?.full_name || 'Cliente'} · {request.customer_phone}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {new Date(request.created_at).toLocaleString('es-PA')}
                    </p>
                    {request.requires_additional_quote ? (
                      <p className="mt-2 text-sm font-semibold text-slate-800">
                        Fuera de cobertura · cotización adicional pendiente
                      </p>
                    ) : request.quoted_total_amount != null ? (
                      <p className="mt-2 text-sm font-semibold text-slate-800">
                        Tarifa fija:{' '}
                        {currencyFormatter.format(
                          Number(request.quoted_total_amount),
                        )}
                      </p>
                    ) : request.quote_status === 'membership_covered' ? (
                      <p className="mt-2 text-sm font-semibold text-slate-800">
                        Asistencia cubierta por membresía
                      </p>
                    ) : null}
                    {request.requires_additional_quote &&
                      request.quoted_base_amount != null && (
                        <p className="mt-1 text-xs text-slate-600">
                          Tarifa base: {currencyFormatter.format(
                            Number(request.quoted_base_amount),
                          )}. Precio final pendiente de cotización.
                        </p>
                      )}
                    {request.pickup_within_coverage !== null &&
                      request.destination_within_coverage !== null && (
                        <p className="mt-1 text-xs text-slate-500">
                          Recogida:{' '}
                          {request.pickup_within_coverage
                            ? 'dentro'
                            : 'fuera'}{' '}
                          · Destino:{' '}
                          {request.destination_within_coverage
                            ? 'dentro'
                            : 'fuera'}{' '}
                          del polígono
                        </p>
                    )}
                    <div className="mt-4 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                      <p>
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
                      {(request.destination_address ||
                        (request.destination_latitude != null &&
                          request.destination_longitude != null)) && (
                        <LocationAddress
                          address={request.destination_address}
                          fallback="Ubicación GPS del destino"
                          label="Destino"
                          latitude={request.destination_latitude}
                          longitude={request.destination_longitude}
                        />
                      )}
                      {request.pickup_latitude != null && (
                        <a
                          className="font-medium text-blue-800 hover:underline"
                          href={`https://www.openstreetmap.org/?mlat=${request.pickup_latitude}&mlon=${request.pickup_longitude}#map=16/${request.pickup_latitude}/${request.pickup_longitude}`}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Abrir ubicación en OpenStreetMap
                        </a>
                      )}
                    </div>
                    {request.notes && (
                      <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                        {request.notes}
                      </p>
                    )}
                    {assignedOperator && (
                      <p className="mt-3 text-sm font-medium text-slate-800">
                        Operador asignado: {assignedOperator.full_name} ·{' '}
                        {assignedOperator.phone}
                      </p>
                    )}
                    {request.accepted_by && (
                      <p className="mt-1 text-sm font-semibold text-emerald-800">
                        Traslado aceptado por:{' '}
                        {acceptingOperator?.full_name || 'Operador registrado'}
                        {request.accepted_at &&
                          ` · ${new Date(request.accepted_at).toLocaleString('es-PA')}`}
                      </p>
                    )}
                    {request.cancellation_reason && (
                      <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                        Motivo de cancelación: {request.cancellation_reason}
                      </p>
                    )}
                  </div>

                  {canDispatch ? (
                    <div className="grid w-full gap-3 rounded-xl bg-slate-50 p-4 lg:max-w-sm">
                      {canManuallyAssign && (
                        <div className="grid gap-2 rounded-lg border border-blue-100 bg-white p-3">
                          <label className="block text-xs font-semibold text-slate-700">
                            Asignación manual
                            <select
                              className="auth-input"
                              disabled={
                                busyRequestId === request.id ||
                                assignableOperators.length === 0
                              }
                              onChange={(event) =>
                                setSelectedOperatorIds((current) => ({
                                  ...current,
                                  [request.id]: event.target.value,
                                }))
                              }
                              value={selectedOperatorIds[request.id] ?? ''}
                            >
                              <option value="">Selecciona un operador disponible</option>
                              {assignableOperators.map((operator) => (
                                <option key={operator.id} value={operator.id}>
                                  {operator.full_name} · {operator.phone} · GPS{' '}
                                  {new Date(operator.last_seen_at).toLocaleTimeString('es-PA')}
                                </option>
                              ))}
                            </select>
                          </label>
                          <p className="text-xs leading-5 text-slate-500">
                            Solo aparecen operadores disponibles, con grúa y
                            ubicación GPS de los últimos dos minutos.
                            {assignableOperators.length === 0 &&
                              ' No hay operadores elegibles en este momento.'}
                          </p>
                          <button
                            className="min-h-10 rounded-lg bg-blue-800 px-4 text-xs font-semibold text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={
                              busyRequestId === request.id ||
                              !assignableOperators.some(
                                (operator) =>
                                  operator.id === selectedOperatorIds[request.id],
                              )
                            }
                            onClick={() =>
                              void runUpdate(request, {
                                operatorId: selectedOperatorIds[request.id],
                              })
                            }
                            type="button"
                          >
                            {busyRequestId === request.id
                              ? 'Asignando...'
                              : 'Asignar operador'}
                          </button>
                        </div>
                      )}
                      {!closedStatuses.has(request.status) && (
                        <label className="block text-xs font-semibold text-slate-700">
                          Motivo de cancelación
                          <textarea
                            className="auth-input min-h-20"
                            maxLength={500}
                            onChange={(event) =>
                              setCancellationReasons((current) => ({
                                ...current,
                                [request.id]: event.target.value,
                              }))
                            }
                            value={cancellationReasons[request.id] ?? ''}
                          />
                        </label>
                      )}
                      {!closedStatuses.has(request.status) && (
                        <button
                          className="min-h-10 rounded-lg border border-rose-200 bg-white px-4 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                          disabled={
                            busyRequestId === request.id ||
                            !(cancellationReasons[request.id] ?? '').trim()
                          }
                          onClick={() => cancelRequest(request)}
                          type="button"
                        >
                          {busyRequestId === request.id
                            ? 'Guardando...'
                            : 'Cancelar solicitud'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-600 lg:max-w-sm">
                      Tu rol permite consultar esta solicitud, pero no cambiar
                      su estado.
                    </p>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Alert({ message }) {
  return (
    <p
      aria-live="polite"
      className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
      role="alert"
    >
      {message}
    </p>
  )
}

export default AdminRequestsPage
