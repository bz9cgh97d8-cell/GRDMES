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
  { key: 'operatorsAvailable', title: 'Operadores disponibles', icon: 'user-check' },
  { key: 'operatorsBusy', title: 'Operadores ocupados', icon: 'tow' },
  { key: 'operatorsOffline', title: 'Operadores desconectados', icon: 'wifi-off' },
  { key: 'operatorsOutOfService', title: 'Fuera de servicio', icon: 'wrench' },
  { key: 'requestsPending', title: 'Solicitudes pendientes', icon: 'clock' },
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

function getRequestStatusClass(status) {
  if (['completed', 'delivered', 'finalized'].includes(status)) {
    return 'is-complete'
  }
  if (['received', 'pending_assignment'].includes(status)) {
    return 'is-pending'
  }
  if (status === 'cancelled') return 'is-cancelled'
  return 'is-active'
}

function AdminDashboardPage() {
  const { session } = useAuth()
  const role = session.user.app_metadata?.admin_role
  const includeIncome = ['owner', 'admin', 'finance'].includes(role)
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [realtimeStatus, setRealtimeStatus] = useState('connecting')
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
    const channelStatuses = { operators: false, requests: false }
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
    const updateRealtimeStatus = (channel, status) => {
      channelStatuses[channel] = status === 'SUBSCRIBED'
      setRealtimeStatus(
        channelStatuses.operators && channelStatuses.requests
          ? 'connected'
          : 'reconnecting',
      )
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
    const requestChannel = subscribeToAdminTowRequests(
      refreshIfActive,
      (status) => {
        if (active) updateRealtimeStatus('requests', status)
      },
    )
    const operatorChannel =
      subscribeToAdminOperatorLocations(
        applyOperatorChange,
        (status) => {
          if (!active) return
          updateRealtimeStatus('operators', status)
          if (status === 'SUBSCRIBED') refreshIfActive()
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

  const realtimeLabel = {
    connected: 'Realtime conectado',
    connecting: 'Conectando Realtime',
    reconnecting: 'Reconectando Realtime',
  }[realtimeStatus]

  return (
    <div className="admin-dashboard-page">
      <section className="admin-dashboard-hero">
        <div className="admin-dashboard-topbar">
          <div
            aria-live="polite"
            className={`admin-realtime-pill is-${realtimeStatus}`}
            role="status"
          >
            <span aria-hidden="true" className="admin-realtime-dot" />
            {realtimeLabel}
          </div>
          <div className="admin-profile-pill" title={session.user.email}>
            <span className="admin-profile-avatar">
              <Icon name="user" />
            </span>
            <span>{session.user.user_metadata?.job_title || 'Trabajo'}</span>
            <Icon className="admin-profile-chevron" name="chevron-down" />
          </div>
        </div>

        <div className="admin-dashboard-hero-content">
          <div>
            <p className="admin-dashboard-eyebrow">Resumen</p>
            <h1>Dashboard</h1>
            <p className="admin-dashboard-subtitle">
              Vista general de la operación de asistencia con grúa.
            </p>
          </div>
          <button
            className="admin-refresh-button"
            disabled={loading}
            onClick={() => refreshDashboard()}
            type="button"
          >
            <Icon className={loading ? 'admin-refreshing' : ''} name="chart" />
            {loading ? 'Actualizando...' : 'Actualizar datos'}
          </button>
        </div>
        <div aria-hidden="true" className="admin-hero-redline" />
      </section>

      <div className="admin-dashboard-content">
        {error && (
          <div className="admin-dashboard-error">
            <Icon name="info" />
            <p>{error}</p>
          </div>
        )}

        <section
          aria-label="Métricas operativas"
          className="admin-dashboard-metrics"
        >
          {dashboardMetrics.map((metric) => (
            <article className="admin-metric-card" key={metric.title}>
              <div className="admin-metric-heading">
                <span className="admin-metric-icon">
                  <Icon name={metric.icon} />
                </span>
                <h2>{metric.title}</h2>
              </div>
              <p className="admin-metric-value">
                {loading || !dashboard
                  ? '—'
                  : metric.key === 'income'
                    ? dashboard.metrics[metric.key] === null
                      ? 'Restringido'
                      : Number(dashboard.metrics[metric.key]).toFixed(2)
                    : dashboard.metrics[metric.key]}
              </p>
              <p className="admin-metric-caption">
                {loading ? 'Cargando...' : 'Actualizado desde Supabase'}
              </p>
            </article>
          ))}
        </section>

        <div className="admin-dashboard-lower">
          <section className="admin-recent-card">
            <div className="admin-recent-heading">
              <span className="admin-recent-icon">
                <Icon name="clock" />
              </span>
              <div>
                <h2>Solicitudes recientes</h2>
                <p>Solicitudes recibidas recientemente.</p>
              </div>
              <Link className="admin-view-all" to="/admin/solicitudes">
                Ver todas
                <Icon name="arrow-right" />
              </Link>
            </div>
            <div className="admin-request-table">
              <div className="admin-request-header">
                <span>Número</span>
                <span>Cliente</span>
                <span>Servicio</span>
                <span>Estado</span>
                <span>Operador</span>
              </div>
              {dashboard?.recentRequests.length ? (
                dashboard.recentRequests.map((request) => (
                  <div className="admin-request-row" key={request.id}>
                    <span className="admin-request-number">
                      {request.request_number}
                    </span>
                    <span>{request.customerName}</span>
                    <span>Grúa</span>
                    <span>
                      <span
                        className={`admin-request-status ${getRequestStatusClass(request.status)}`}
                      >
                        {statusLabels[request.status] || request.status}
                      </span>
                    </span>
                    <span>{request.operatorName}</span>
                  </div>
                ))
              ) : (
                <p className="admin-request-empty">
                  {loading
                    ? 'Cargando solicitudes...'
                    : 'No hay solicitudes para mostrar.'}
                </p>
              )}
            </div>
          </section>

          <aside aria-label="Siempre en ruta" className="admin-route-card">
            <p>Siempre</p>
            <p>
              en <span>Ruta</span>
            </p>
            <span aria-hidden="true" className="admin-route-underline" />
          </aside>
        </div>
      </div>
    </div>
  )
}

export default AdminDashboardPage
