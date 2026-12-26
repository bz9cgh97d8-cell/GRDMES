import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import Icon from '../../components/ui/Icon.jsx'
import { getPublicPlansAndRates } from '../../services/serviceRequestService.js'

function PlansPage() {
  const [catalog, setCatalog] = useState({ plans: [], rates: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    getPublicPlansAndRates()
      .then((data) => {
        if (active) setCatalog(data)
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar los planes y tarifas.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link aria-label="Radhames Car Services, inicio" className="inline-flex" to="/">
            <BrandLogo />
          </Link>
          <Link
            className="text-sm font-semibold text-blue-800 hover:text-blue-950"
            to="/"
          >
            Volver al portal
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <p className="section-eyebrow">Información comercial</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
          Planes y tarifas de grúa
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
          Consulta las opciones y precios publicados por Radhames Car Services.
          Las compras en línea no están activadas; los pagos requieren una
          pasarela configurada y verificada.
        </p>

        {error && (
          <p
            aria-live="polite"
            className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            role="alert"
          >
            {error}
          </p>
        )}
        {loading ? (
          <p className="mt-8 text-sm text-slate-500">Consultando tarifas...</p>
        ) : (
          <>
            <section className="mt-9" aria-labelledby="plans-heading">
              <h2 className="text-xl font-semibold text-slate-950" id="plans-heading">
                Membresías
              </h2>
              {catalog.plans.length === 0 ? (
                <EmptyCatalog message="No hay planes activos publicados todavía." />
              ) : (
                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {catalog.plans.map((plan) => (
                    <article
                      className="rounded-2xl border border-slate-200 bg-white p-6"
                      key={plan.id}
                    >
                      <h3 className="text-lg font-semibold text-slate-950">
                        {plan.name}
                      </h3>
                      <p className="mt-3 text-2xl font-semibold text-blue-900">
                        PAB {Number(plan.price).toFixed(2)}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {plan.duration_days} días · {plan.included_tows}{' '}
                        {plan.included_tows === 1 ? 'grúa incluida' : 'grúas incluidas'}
                      </p>
                      {plan.conditions && (
                        <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                          {plan.conditions}
                        </p>
                      )}
                      <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                        Compra no disponible en línea.
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="mt-10" aria-labelledby="rates-heading">
              <h2 className="text-xl font-semibold text-slate-950" id="rates-heading">
                Servicio particular
              </h2>
              {catalog.rates.length === 0 ? (
                <EmptyCatalog message="No hay tarifas activas publicadas todavía." />
              ) : (
                <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="grid grid-cols-[1fr_auto] gap-3 bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <span>Zona de cobertura</span>
                    <span>Tarifa</span>
                  </div>
                  {catalog.rates.map((rate) => (
                    <div
                      className="grid grid-cols-[1fr_auto] gap-3 border-t border-slate-100 px-5 py-4 text-sm"
                      key={rate.id}
                    >
                      <span className="text-slate-700">
                        {[rate.district, rate.province].filter(Boolean).join(', ') ||
                          'Tarifa general'}
                      </span>
                      <span className="font-semibold text-slate-950">
                        {rate.currency} {Number(rate.price).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        <div className="mt-9 flex flex-wrap gap-3">
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900"
            to="/acceso"
          >
            Acceder a mi cuenta
            <Icon className="size-4" name="arrow-right" />
          </Link>
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            to="/"
          >
            Ir al portal
          </Link>
        </div>
      </main>
    </div>
  )
}

function EmptyCatalog({ message }) {
  return (
    <p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
      {message}
    </p>
  )
}

export default PlansPage
