import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import Icon from '../../components/ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import { signOutCustomer } from '../../services/authService.js'
import { getCustomerProfile } from '../../services/customerService.js'
import { getCustomerMembershipOverview } from '../../services/serviceRequestService.js'

function CustomerDashboardPage() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const [profileState, setProfileState] = useState({
    error: '',
    loading: true,
    profile: null,
    userId: null,
  })
  const [membershipState, setMembershipState] = useState({
    error: '',
    loading: true,
    memberships: [],
    rates: [],
    userId: null,
  })
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const user = session.user
  const metadataName = user.user_metadata?.full_name
  const currentProfileState =
    profileState.userId === user.id ? profileState : null
  const profile = currentProfileState?.profile ?? null
  const profileError = currentProfileState?.error ?? ''
  const currentMembershipState =
    membershipState.userId === user.id ? membershipState : null
  const memberships = currentMembershipState?.memberships ?? []
  const rates = currentMembershipState?.rates ?? []
  const membershipLoading = currentMembershipState?.loading ?? true
  const membershipError = currentMembershipState?.error ?? ''
  const activeMembership = memberships.find(
    (membership) =>
      membership.status === 'active' &&
      new Date(membership.expires_at).getTime() > Date.now(),
  )
  const displayName =
    [profile?.full_name, metadataName].find(
      (name) => typeof name === 'string' && name.trim(),
    )?.trim() || user.email

  useEffect(() => {
    let active = true

    getCustomerProfile()
      .then((customerProfile) => {
        if (active) {
          setProfileState({
            error: '',
            loading: false,
            profile: customerProfile,
            userId: user.id,
          })
        }
      })
      .catch((error) => {
        if (active) {
          setProfileState({
            error:
              error instanceof Error
                ? error.message
                : 'No se pudo cargar tu perfil de cliente.',
            loading: false,
            profile: null,
            userId: user.id,
          })
        }
      })

    return () => {
      active = false
    }
  }, [user.id])

  useEffect(() => {
    let active = true

    getCustomerMembershipOverview(user.id)
      .then(({ memberships: nextMemberships, rates: nextRates }) => {
        if (active) {
          setMembershipState({
            error: '',
            loading: false,
            memberships: nextMemberships,
            rates: nextRates,
            userId: user.id,
          })
        }
      })
      .catch((error) => {
        if (active) {
          setMembershipState({
            error:
              error instanceof Error
                ? error.message
                : 'No se pudieron cargar tus membresías y tarifas.',
            loading: false,
            memberships: [],
            rates: [],
            userId: user.id,
          })
        }
      })

    return () => {
      active = false
    }
  }, [user.id])

  async function handleSignOut() {
    setSignOutError('')
    setSigningOut(true)
    try {
      await signOutCustomer()
      navigate('/', { replace: true })
    } catch (error) {
      setSignOutError(
        error instanceof Error
          ? error.message
          : 'No se pudo cerrar la sesión. Inténtalo nuevamente.',
      )
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-8">
          <Link
            aria-label="Radhames Car Services, inicio"
            className="inline-flex"
            to="/"
          >
            <BrandLogo size="sm" subtitle="Portal de clientes" />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            {user.app_metadata?.role === 'admin' && (
              <Link
                className="inline-flex min-h-10 items-center rounded-lg border border-blue-200 px-3 text-xs font-semibold text-blue-800 transition hover:bg-blue-50 sm:px-4 sm:text-sm"
                to="/admin"
              >
                <span className="sm:hidden">Admin</span>
                <span className="hidden sm:inline">
                  Panel administrativo
                </span>
              </Link>
            )}
            <button
              className="customer-action customer-action--secondary min-h-10 px-3 text-xs sm:px-4 sm:text-sm"
              disabled={signingOut}
              onClick={handleSignOut}
              type="button"
            >
              {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-10">
        <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="section-eyebrow">Tu espacio de asistencia</p>
            <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              Hola, {displayName}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Consulta tu membresía, revisa tus solicitudes o pide asistencia
              cuando la necesites.
            </p>
          </div>
          <Link
            className="customer-action customer-action--primary self-start sm:self-auto"
            to="/dashboard/solicitar"
          >
            <Icon className="size-4" name="tow" />
            Solicitar asistencia
            <Icon className="size-4" name="arrow-right" />
          </Link>
        </div>

        {signOutError && (
          <p
            aria-live="polite"
            className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            {signOutError}
          </p>
        )}

        <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-7">
          <aside className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 lg:sticky lg:top-6">
            <p className="hidden px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400 lg:block">
              Menú de cliente
            </p>
            <nav
              aria-label="Navegación del portal de clientes"
              className="grid grid-cols-3 gap-2 lg:flex lg:flex-col"
            >
              <CustomerNavItem active icon="grid" label="Resumen" to="/dashboard" />
              <CustomerNavItem
                icon="clipboard"
                label="Solicitudes"
                to="/dashboard/solicitudes"
              />
              <CustomerNavItem icon="shield" label="Planes" to="/planes" />
            </nav>
            <div className="mt-4 hidden rounded-xl bg-slate-50 p-4 lg:block">
              <span className="grid size-9 place-items-center rounded-lg bg-white text-blue-800 shadow-sm">
                <Icon className="size-4" name="tow" />
              </span>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                ¿Necesitas ayuda en carretera?
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Inicia una solicitud y comparte tu ubicación con nuestro equipo.
              </p>
              <Link
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-800 hover:text-blue-950"
                to="/dashboard/solicitar"
              >
                Pedir asistencia
                <Icon className="size-3.5" name="arrow-right" />
              </Link>
            </div>
          </aside>

          <div className="min-w-0">
            {profileError && (
              <p
                aria-live="polite"
                className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm leading-6 text-red-800"
                role="alert"
              >
                {profileError}
              </p>
            )}

            <section
              aria-labelledby="membership-heading"
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-blue-800">
                    <Icon name="shield" />
                  </span>
                  <div className="min-w-0">
                    <p className="section-eyebrow">Tu cobertura</p>
                    <h2
                      className="mt-1 break-words text-lg font-semibold text-slate-950 sm:text-xl"
                      id="membership-heading"
                    >
                      {membershipLoading
                        ? 'Consultando membresía...'
                        : activeMembership
                          ? activeMembership.membership_plans?.name ||
                            'Membresía activa'
                          : 'Sin membresía activa'}
                    </h2>
                    <p className="mt-1 text-sm leading-5 text-slate-500">
                      {activeMembership
                        ? `Vigente hasta el ${new Date(activeMembership.expires_at).toLocaleDateString('es-PA')}.`
                        : membershipLoading
                          ? 'Estamos buscando tus beneficios.'
                          : 'Puedes revisar los planes y tarifas disponibles.'}
                    </p>
                  </div>
                </div>
                {activeMembership ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                    <Icon className="size-3.5" name="check" />
                    Vigente
                  </span>
                ) : (
                  <Link
                    className="customer-action customer-action--secondary min-h-9 px-3 text-xs"
                    to="/planes"
                  >
                    Explorar planes
                    <Icon className="size-3.5" name="arrow-right" />
                  </Link>
                )}
              </div>

              {activeMembership && (
                <div className="grid grid-cols-2 border-t border-slate-100 bg-slate-50/70">
                  <div className="px-5 py-4 sm:px-6">
                    <p className="text-xs font-medium text-slate-500">
                      Asistencias disponibles
                    </p>
                    <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
                      {activeMembership.assists_available}
                    </p>
                  </div>
                  <div className="border-l border-slate-200 px-5 py-4 sm:px-6">
                    <p className="text-xs font-medium text-slate-500">
                      Asistencias utilizadas
                    </p>
                    <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
                      {activeMembership.assists_used}
                    </p>
                  </div>
                </div>
              )}
              {membershipError && (
                <p
                  aria-live="polite"
                  className="border-t border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-900 sm:px-6"
                  role="status"
                >
                  {membershipError}
                </p>
              )}
            </section>

            <section
              aria-label="Resumen de la cuenta"
              className="mt-5 grid gap-4 sm:grid-cols-2"
            >
              <SummaryCard
                description="Consulta el estado y el historial de tus servicios."
                icon="clipboard"
                title="Mis solicitudes"
                value={
                  <Link
                    className="inline-flex items-center gap-1 text-blue-800 underline-offset-4 transition hover:text-blue-950 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-blue-800"
                    to="/dashboard/solicitudes"
                  >
                    Ver solicitudes
                  </Link>
                }
              />
              <SummaryCard
                description="El registro de vehículos estará disponible próximamente."
                icon="car"
                title="Vehículos"
                value="Próximamente"
              />
            </section>

            <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700">
                  <Icon className="size-4" name="tow" />
                </span>
                <div>
                  <h2 className="font-semibold text-slate-950">
                    Historial de servicios
                  </h2>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-slate-600">
                    Revisa el estado de tus solicitudes y la ubicación reciente
                    del operador asignado.
                  </p>
                </div>
              </div>
              <Link
                className="customer-action customer-action--secondary min-h-10 shrink-0 px-3 text-sm"
                to="/dashboard/solicitudes"
              >
                Abrir historial
                <Icon className="size-4" name="arrow-right" />
              </Link>
            </section>

            <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-950">
                    Planes y tarifas individuales
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Consulta los precios publicados para tu zona.
                  </p>
                </div>
                <Link
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-800 transition hover:bg-rose-50 hover:text-blue-950 focus-visible:outline-2 focus-visible:outline-blue-800"
                  to="/planes"
                >
                  Ver catálogo
                  <Icon className="size-4" name="arrow-right" />
                </Link>
              </div>
              {rates.length > 0 ? (
                <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {rates.map((rate) => (
                    <li
                      className="rounded-xl border border-slate-100 bg-slate-50 p-4"
                      key={rate.id}
                    >
                      <p className="text-sm font-medium text-slate-700">
                        {rate.district || rate.province || 'Tarifa general'}
                      </p>
                      <p className="mt-1 text-base font-semibold text-slate-950">
                        {rate.currency} {Number(rate.price).toFixed(2)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : !membershipLoading && !membershipError ? (
                <p className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">
                  No hay tarifas individuales disponibles para mostrar en este
                  momento.
                </p>
              ) : null}
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}

function CustomerNavItem({ active = false, icon, label, to }) {
  return (
    <Link
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-center text-xs font-semibold transition hover:-translate-y-0.5 lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm ${
        active
          ? 'bg-rose-50 text-blue-800'
          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'
      }`}
      to={to}
    >
      <Icon className="size-4" name={icon} />
      {label}
    </Link>
  )
}

function SummaryCard({ description, icon, title, value }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700">
          <Icon className="size-4" name={icon} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          <p className="mt-1 text-base font-semibold text-slate-950">{value}</p>
        </div>
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">{description}</p>
    </article>
  )
}

export default CustomerDashboardPage
