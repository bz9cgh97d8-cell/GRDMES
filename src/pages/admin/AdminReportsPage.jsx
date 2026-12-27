import { useCallback, useEffect, useState } from 'react'
import Icon from '../../components/ui/Icon.jsx'
import { getAdminReportsData } from '../../services/serviceRequestService.js'

const statusLabels = {
  received: 'Solicitud recibida',
  pending_assignment: 'Pendiente de asignación',
  operator_assigned: 'Operador asignado',
  accepted: 'Aceptada',
  picked_up: 'Recogido',
  delivered: 'Entregado',
  finalized: 'Finalizado',
  operator_en_route: 'Operador en camino',
  operator_on_site: 'Operador en ubicación',
  completed: 'Servicio completado',
  cancelled: 'Cancelado',
}

function AdminReportsPage() {
  const [days, setDays] = useState(30)
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadReport = useCallback(() => getAdminReportsData(days), [days])

  useEffect(() => {
    let active = true
    loadReport()
      .then((nextReport) => {
        if (!active) return
        setReport(nextReport)
        setError('')
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudo generar el reporte.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [loadReport])

  const maximumCount = Math.max(
    ...(report?.requests.map((item) => item.count) || [0]),
    1,
  )

  return (
    <div>
      <p className="section-eyebrow">Operación</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Reportes
      </h1>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-xl text-sm leading-6 text-slate-600">
          Resumen de servicios creados y transacciones registradas durante el
          periodo elegido.
        </p>
        <label className="block text-xs font-semibold text-slate-700">
          Periodo
          <select
            className="auth-input min-w-40"
            onChange={(event) => setDays(Number(event.target.value))}
            value={days}
          >
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
          </select>
        </label>
      </div>

      {error && (
        <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}

      <section className="mt-6 grid gap-4 sm:grid-cols-3">
        <MetricCard
          icon="clipboard"
          label="Solicitudes en el periodo"
          value={
            report
              ? report.requests.reduce((sum, item) => sum + item.count, 0)
              : '—'
          }
        />
        <MetricCard
          icon="users"
          label="Nuevos clientes"
          value={report?.newCustomers ?? '—'}
        />
        <MetricCard
          icon="dollar"
          label="Pagos aprobados registrados (PAB)"
          value={
            report
              ? report.income === null
                ? 'Restringido'
                : Number(report.income).toFixed(2)
              : '—'
          }
          detail={
            report ? `${report.payments} transacciones registradas` : ''
          }
        />
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
        <h2 className="font-semibold text-slate-950">
          Solicitudes por estado
        </h2>
        {loading ? (
          <p className="mt-5 text-sm text-slate-500">Generando reporte...</p>
        ) : report?.requests.every((item) => item.count === 0) ? (
          <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
            No hay solicitudes en este periodo.
          </p>
        ) : (
          <div className="mt-5 space-y-4">
            {report?.requests.map((item) => (
              <div className="grid grid-cols-[minmax(120px,0.8fr)_minmax(80px,2fr)_36px] items-center gap-3" key={item.status}>
                <span className="text-sm text-slate-700">
                  {statusLabels[item.status]}
                </span>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-700"
                    style={{
                      width: `${(item.count / maximumCount) * 100}%`,
                    }}
                  />
                </div>
                <span className="text-right text-sm font-semibold text-slate-900">
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500">
        <Icon className="mt-0.5 size-4 shrink-0" name="info" />
        Los ingresos se calculan únicamente desde pagos aprobados en Supabase.
        No se generan estimaciones ni ingresos pendientes.
      </p>
    </div>
  )
}

function MetricCard({ detail, icon, label, value }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-lg bg-blue-50 text-blue-800">
          <Icon name={icon} />
        </span>
        <h2 className="text-sm text-slate-600">{label}</h2>
      </div>
      <p className="mt-5 text-2xl font-semibold text-slate-950">{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </article>
  )
}

export default AdminReportsPage
