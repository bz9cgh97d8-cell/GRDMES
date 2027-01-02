import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import {
  getAdminDashboardData,
  getAdminOperators,
  subscribeToAdminOperatorLocations,
  subscribeToAdminTowRequests,
} from '../../services/serviceRequestService.js'
import { supabaseClient } from '../../lib/supabaseClient.js'

const dashboardMetrics = [
  { key: 'customers', title: 'Total de clientes', icon: 'users' },
  { key: 'operatorsAvailable', title: 'Operadores disponibles', icon: 'tow' },
  { key: 'operatorsBusy', title: 'Operadores ocupados', icon: 'tow' },
  { key: 'operatorsOffline', title: 'Operadores desconectados', icon: 'tow' },
  { key: 'operatorsOutOfService', title: 'Fuera de servicio', icon: 'tow' },
  { key: 'requestsPending', title: 'Solicitudes pendientes', icon: 'clipboard' },
  { key: 'servicesActive', title: 'Servicios activos', icon: 'tow' },
  { key: 'servicesCompleted', title: 'Servicios completados', icon: 'check' },
  { key: 'membershipsActive', title: 'Membresías activas', icon: 'shield' },
  { key: 'income', title: 'Ingresos aprobados (PAB)', icon: 'dollar' },
]

const statusLabels = {
  received: 'Recibida',
  pending_assignment: 'Pendiente',
  operator_assigned: 'Operador asignado',
  accepted: 'Aceptada',
  picked_up: 'Recogido',
  delivered: 'Entregado',
  finalized: 'Finalizado',
  operator_en_route: 'En camino',
  operator_on_site: 'En ubicación',
  completed: 'Completado',
  cancelled: 'Cancelado',
}

function AdminDashboardPage() {
  const { session } = useAuth()
  const role = session.user.app_metadata?.admin_role
  const includeIncome = ['owner', 'admin', 'finance'].includes(role)
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const latestDashboardRequest = useRef(0)
  const operatorAvailability = useRef(new Map())

  const loadDashboard = useCallback(
    () => getAdminDashboardData(includeIncome),
    [includeIncome],
  )

  const refreshDashboard = useCallback(
    async (isActive = () => true) => {
      const requestId = ++latestDashboardRequest.current
      try {
        const nextDashboard = await loadDashboard()
        if (!isActive() || requestId !== latestDashboardRequest.current) return
        setDashboard(nextDashboard)
        setError('')
      } catch (loadError) {
        if (isActive() && requestId === latestDashboardRequest.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las métricas administrativas.',
          )
        }
      } finally {
        if (isActive() && requestId === latestDashboardRequest.current) {
          setLoading(false)
        }
      }
    },
    [loadDashboard],
  )

  useEffect(() => {
    let active = true
    const requestId = ++latestDashboardRequest.current
    loadDashboard()
      .then((nextDashboard) => {
        if (!active || requestId !== latestDashboardRequest.current) return
        setDashboard(nextDashboard)
        setError('')
      })
      .catch((loadError) => {
        if (active && requestId === latestDashboardRequest.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las métricas administrativas.',
          )
        }
      })
      .finally(() => {
        if (active && requestId === latestDashboardRequest.current) {
          setLoading(false)
        }
      })

    const refreshIfActive = () => {
      const refreshRequestId = ++latestDashboardRequest.current
      loadDashboard()
        .then((nextDashboard) => {
          if (
            !active ||
            refreshRequestId !== latestDashboardRequest.current
          ) {
            return
          }
          setDashboard(nextDashboard)
          setError('')
        })
        .catch((loadError) => {
          if (
            active &&
            refreshRequestId === latestDashboardRequest.current
          ) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : 'No se pudieron cargar las métricas administrativas.',
            )
          }
        })
        .finally(() => {
          if (
            active &&
            refreshRequestId === latestDashboardRequest.current
          ) {
            setLoading(false)
          }
        })
    }
    const applyOperatorChange = (payload) => {
      const nextOperator = payload?.new
      if (payload?.eventType === 'DELETE') {
        if (payload?.old?.id) {
          operatorAvailability.current.delete(payload.old.id)
        }
        refreshIfActive()
        return
      }
      if (!nextOperator?.id) {
        refreshIfActive()
        return
      }
      const previousAvailability = operatorAvailability.current.get(
        nextOperator.id,
      )
      operatorAvailability.current.set(
        nextOperator.id,
        nextOperator.availability,
      )
      if (
        payload.eventType === 'INSERT' ||
        previousAvailability === undefined ||
        previousAvailability !== nextOperator.availability
      ) {
        refreshIfActive()
      }
    }
    void getAdminOperators()
      .then((operators) => {
        operatorAvailability.current = new Map(
          operators.map((operator) => [operator.id, operator.availability]),
        )
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudo sincronizar el estado de los operadores.',
          )
        }
      })
    const requestChannel = subscribeToAdminTowRequests(refreshIfActive)
    const operatorChannel =
      subscribeToAdminOperatorLocations(
        applyOperatorChange,
        (status) => {
          if (active && status === 'SUBSCRIBED') refreshIfActive()
        },
      )
    const interval = window.setInterval(refreshIfActive, 30000)

    return () => {
      active = false
      latestDashboardRequest.current += 1
      window.clearInterval(interval)
      supabaseClient?.removeChannel(requestChannel)
      supabaseClient?.removeChannel(operatorChannel)
    }
  }, [loadDashboard])

  return (
    <div>
      <div className="admin-dashboard-hero flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Resumen</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            Dashboard
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Vista general de la operación de asistencia con grúa.
          </p>
        </div>
        <button
          className="w-fit rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          onClick={() => refreshDashboard()}
          type="button"
        >
          {loading ? 'Actualizando...' : 'Actualizar datos'}
        </button>
      </div>

      {error && (
        <div className="mt-7 flex gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm leading-6 text-red-900">
          <Icon className="mt-0.5 size-5 shrink-0" name="info" />
          <p>{error}</p>
        </div>
      )}

      <section
        aria-label="Métricas operativas"
        className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        {dashboardMetrics.map((metric) => (
          <article
            className="rounded-xl border border-slate-200 bg-white p-5"
            key={metric.title}
          >
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-lg bg-slate-100 text-slate-600">
                <Icon name={metric.icon} />
              </span>
              <h2 className="text-sm font-medium text-slate-600">
                {metric.title}
              </h2>
            </div>
            <p className="mt-5 text-2xl font-semibold tracking-tight text-slate-950">
              {loading || !dashboard
                ? '—'
                : metric.key === 'income'
                  ? dashboard.metrics[metric.key] === null
                    ? 'Restringido'
                    : Number(dashboard.metrics[metric.key]).toFixed(2)
                  : dashboard.metrics[metric.key]}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {loading ? 'Cargando...' : 'Actualizado desde Supabase'}
            </p>
          </article>
        ))}
      </section>

      <section className="mt-7 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-semibold text-slate-950">Solicitudes recientes</h2>
          <p className="mt-1 text-xs text-slate-500">
            Solicitudes recibidas recientemente.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:grid-cols-5">
          <span>Número</span>
          <span>Cliente</span>
          <span>Servicio</span>
          <span>Estado</span>
          <span>Operador</span>
        </div>
        {dashboard?.recentRequests.length ? (
          dashboard.recentRequests.map((request) => (
            <div
              className="grid grid-cols-2 gap-3 border-b border-slate-100 px-5 py-4 text-sm text-slate-700 last:border-0 sm:grid-cols-5"
              key={request.id}
            >
              <span className="font-semibold text-slate-900">
                {request.request_number}
              </span>
              <span>{request.customerName}</span>
              <span>Grúa</span>
              <span>{statusLabels[request.status] || request.status}</span>
              <span>{request.operatorName}</span>
            </div>
          ))
        ) : (
          <p className="px-5 py-10 text-center text-sm text-slate-500">
            {loading
              ? 'Cargando solicitudes...'
              : 'No hay solicitudes para mostrar.'}
          </p>
        )}
        <div className="border-t border-slate-100 px-5 py-4">
          <Link
            className="text-sm font-semibold text-blue-800 hover:underline"
            to="/admin/solicitudes"
          >
            Abrir bandeja de solicitudes
          </Link>
        </div>
      </section>
    </div>
  )
}

export default AdminDashboardPage
