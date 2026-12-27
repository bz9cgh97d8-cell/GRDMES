import { useCallback, useEffect, useState } from 'react'
import { getAdminCustomers } from '../../services/serviceRequestService.js'

function AdminCustomersPage() {
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadCustomers = useCallback(() => getAdminCustomers(), [])

  useEffect(() => {
    let active = true
    loadCustomers()
      .then((nextCustomers) => {
        if (!active) return
        setCustomers(nextCustomers)
        setError('')
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar los clientes.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [loadCustomers])

  return (
    <div>
      <p className="section-eyebrow">Relaciones con clientes</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Clientes
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        Datos privados consultados con el rol administrativo.
      </p>
      {error && (
        <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="mt-6 text-sm text-slate-500">Cargando clientes...</p>
      ) : customers.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
          No hay cuentas de clientes registradas.
        </p>
      ) : (
        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-[1.3fr_1fr_0.7fr_0.7fr_0.7fr] gap-4 bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid">
            <span>Cliente</span>
            <span>Contacto</span>
            <span>Estado</span>
            <span>Servicios</span>
            <span>Membresías</span>
          </div>
          {customers.map((customer) => (
            <article
              className="grid gap-2 border-t border-slate-100 px-5 py-4 text-sm md:grid-cols-[1.3fr_1fr_0.7fr_0.7fr_0.7fr] md:items-center md:gap-4"
              key={customer.id}
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {customer.profile?.full_name || 'Sin nombre registrado'}
                </p>
                <p className="mt-1 break-all text-xs text-slate-500">
                  ID {customer.id}
                </p>
              </div>
              <div className="text-slate-600">
                <p>{customer.profile?.phone || 'Sin teléfono'}</p>
                <p className="mt-1 text-xs">
                  Cliente desde{' '}
                  {new Date(customer.created_at).toLocaleDateString('es-PA')}
                </p>
              </div>
              <span className="text-slate-600">
                {customer.is_active ? 'Activo' : 'Inactivo'}
              </span>
              <span className="text-slate-600">{customer.requestCount}</span>
              <span className="text-slate-600">{customer.memberships.length}</span>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default AdminCustomersPage
