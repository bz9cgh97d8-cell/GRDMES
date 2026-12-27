import { useCallback, useEffect, useState } from 'react'
import { getAdminPayments } from '../../services/serviceRequestService.js'

const paymentLabels = {
  pending: 'Pendiente',
  approved: 'Aprobado',
  rejected: 'Rechazado',
}

function AdminPaymentsPage() {
  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadPayments = useCallback(() => getAdminPayments(), [])

  useEffect(() => {
    let active = true
    loadPayments()
      .then((nextPayments) => {
        if (!active) return
        setPayments(nextPayments)
        setError('')
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las transacciones.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [loadPayments])

  return (
    <div>
      <p className="section-eyebrow">Finanzas</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Pagos
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        Registro de transacciones sin datos de tarjeta. No hay pasarela
        configurada y esta pantalla no inicia cobros ni aprueba pagos.
      </p>
      <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        Antes de aceptar dinero, configura una pasarela compatible con Panamá y
        confirma sus notificaciones desde un backend seguro.
      </div>
      {error && (
        <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="mt-6 text-sm text-slate-500">Cargando transacciones...</p>
      ) : payments.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
          No hay pagos registrados. No se crean transacciones de ejemplo.
        </p>
      ) : (
        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {payments.map((payment) => (
            <article
              className="grid gap-2 border-b border-slate-100 px-5 py-4 text-sm last:border-0 sm:grid-cols-4 sm:items-center"
              key={payment.id}
            >
              <span className="break-all font-medium text-slate-800">
                {payment.provider_reference || payment.id}
              </span>
              <span className="font-semibold text-slate-950">
                {payment.currency} {Number(payment.amount).toFixed(2)}
              </span>
              <span className="text-slate-600">
                {paymentLabels[payment.status] || payment.status}
              </span>
              <span className="text-xs text-slate-500">
                {new Date(payment.created_at).toLocaleString('es-PA')}
              </span>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default AdminPaymentsPage
