import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import CustomerPortalHeader from '../../components/customer/CustomerPortalHeader.jsx'
import Icon from '../../components/ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import { supabaseClient } from '../../lib/supabaseClient.js'
import {
  getCustomerTowRequests,
  subscribeToCustomerTowRequests,
} from '../../services/serviceRequestService.js'
import requestStatusLabels from './requestStatusLabels.js'

const currencyFormatter = new Intl.NumberFormat('es-PA', {
  style: 'currency',
  currency: 'USD',
})

function CustomerRequestsPage() {
  const { session } = useAuth()
  const customerId = session.user.id
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const latestRequest = useRef(0)

  const loadRequests = useCallback(
    () => getCustomerTowRequests(customerId),
    [customerId],
  )

  const refreshRequests = useCallback(
    async (isActive = () => true) => {
      const requestId = ++latestRequest.current
      try {
        const nextRequests = await loadRequests()
        if (!isActive() || requestId !== latestRequest.current) return
        setRequests(nextRequests)
        setError('')
      } catch (loadError) {
        if (isActive() && requestId === latestRequest.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar tus solicitudes.',
          )
        }
      } finally {
        if (isActive() && requestId === latestRequest.current) {
          setLoading(false)
        }
      }
    },
    [loadRequests],
  )

  useEffect(() => {
    let active = true
    const applyRequests = (requestId, nextRequests) => {
      if (!active || requestId !== latestRequest.current) return
      setRequests(nextRequests)
      setError('')
    }
    const applyLoadError = (requestId, loadError) => {
      if (!active || requestId !== latestRequest.current) return
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar tus solicitudes.',
      )
    }
    const finishLoad = (requestId) => {
      if (active && requestId === latestRequest.current) {
        setLoading(false)
      }
    }
    const initialRequestId = ++latestRequest.current
    getCustomerTowRequests(customerId)
      .then((nextRequests) => applyRequests(initialRequestId, nextRequests))
      .catch((loadError) => applyLoadError(initialRequestId, loadError))
      .finally(() => finishLoad(initialRequestId))

    const refreshIfActive = () => {
      const requestId = ++latestRequest.current
      getCustomerTowRequests(customerId)
        .then((nextRequests) => applyRequests(requestId, nextRequests))
        .catch((loadError) => applyLoadError(requestId, loadError))
        .finally(() => finishLoad(requestId))
    }
    const channel = supabaseClient
      ? subscribeToCustomerTowRequests(customerId, refreshIfActive)
      : null
    const interval = window.setInterval(refreshIfActive, 30000)

    return () => {
      active = false
      latestRequest.current += 1
      window.clearInterval(interval)
      if (channel) supabaseClient?.removeChannel(channel)
    }
  }, [customerId])

  return (
    <div className="min-h-screen bg-slate-50">
      <CustomerPortalHeader />

      <main className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-eyebrow">Área de clientes</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
              Mis solicitudes
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Abre una solicitud para consultar únicamente su estado.
            </p>
          </div>
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white transition hover:bg-blue-900"
            to="/dashboard/solicitar"
          >
            <Icon className="size-4" name="tow" />
            Solicitar asistencia
          </Link>
        </div>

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
            Cargando tus solicitudes...
          </p>
        ) : error ? null : requests.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <p className="font-medium text-slate-900">
              Aún no tienes solicitudes de grúa.
            </p>
            <Link
              className="mt-4 inline-flex text-sm font-semibold text-blue-800 hover:underline"
              to="/dashboard/solicitar"
            >
              Crear mi primera solicitud
            </Link>
          </div>
        ) : (
          <div className="mt-8 space-y-3">
            {requests.map((request) => (
              <Link
                className="block rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-blue-200 hover:shadow-sm"
                key={request.id}
                to={`/dashboard/solicitudes/${request.id}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-950">
                      {request.request_number}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {new Date(request.created_at).toLocaleString('es-PA')}
                    </p>
                    {request.requires_additional_quote ? (
                      <p className="mt-2 text-sm font-medium text-amber-800">
                        Fuera de cobertura · cotización adicional pendiente
                      </p>
                    ) : request.quoted_total_amount != null ? (
                      <p className="mt-2 text-sm font-medium text-slate-700">
                        Tarifa fija:{' '}
                        {currencyFormatter.format(
                          Number(request.quoted_total_amount),
                        )}
                      </p>
                    ) : request.quote_status === 'membership_covered' ? (
                      <p className="mt-2 text-sm font-medium text-slate-700">
                        Asistencia cubierta por membresía
                      </p>
                    ) : null}
                  </div>
                  <span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800">
                    <span className="size-2 rounded-full bg-blue-700" />
                    {requestStatusLabels[request.status] || request.status}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        <button
          className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          onClick={() => refreshRequests()}
          type="button"
        >
          <Icon className="size-4" name="refresh" />
          Actualizar
        </button>
      </main>
    </div>
  )
}

export default CustomerRequestsPage
