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
        <div className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link aria-label="Radhames Car Services, inicio" className="inline-flex" to="/">
            <BrandLogo />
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
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 sm:px-4 sm:text-sm"
              disabled={signingOut}
              onClick={handleSignOut}
              type="button"
            >
              {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="section-eyebrow">Área de clientes</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
              Hola, {displayName}
            </h1>
            <p className="mt-3 text-sm text-slate-600">
              Desde aquí podrás revisar tu cuenta y tus solicitudes de grúa.
            </p>
          </div>
          <Link
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 text-sm font-semibold text-white transition hover:bg-blue-900"
            to="/dashboard/solicitar"
          >
            <Icon name="tow" />
            Solicitar grúa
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

        {profileError && (
          <p
            aria-live="polite"
            className="mt-8 rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm leading-6 text-red-800 sm:px-5"
            role="alert"
          >
            {profileError}
          </p>
        )}

        <section aria-label="Resumen de la cuenta" className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <SummaryCard
            description={
              membershipLoading
                ? 'Cargando desde Supabase...'
                : activeMembership
                  ? `Vence el ${new Date(activeMembership.expires_at).toLocaleDateString('es-PA')}.`
                  : membershipError || 'Consulta planes y tarifas configurados.'
            }
            icon="shield"
            title="Membresía"
            value={
              membershipLoading
                ? 'Cargando...'
                : activeMembership
                  ? `${activeMembership.membership_plans?.name || 'Activa'} · ${activeMembership.assists_available} asistencias`
                  : 'Sin membresía activa'
            }
          />
          <SummaryCard
            description="Consulta el estado de tus servicios en una pantalla independiente."
            icon="tow"
            title="Solicitudes de grúa"
            value={<Link className="text-blue-800 hover:underline" to="/dashboard/solicitudes">Mis solicitudes</Link>}
          />
          <SummaryCard
            description="Tus vehículos se podrán administrar en una etapa posterior."
            icon="car"
            title="Vehículos"
            value="Pendiente de conectar"
          />
        </section>

        <section className="mt-8 flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div>
            <h2 className="font-semibold text-slate-950">
              Historial de servicios
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Abre una solicitud en su propia pantalla para ver el estado y, si
              hay operador asignado, su ubicación reciente.
            </p>
          </div>
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white transition hover:bg-blue-900"
            to="/dashboard/solicitudes"
          >
            Ver mis solicitudes
          </Link>
        </section>

        <div className="mt-8">
          <Link
            className="inline-flex items-center gap-2 text-sm font-semibold text-blue-800 hover:text-blue-950"
            to="/#servicios"
          >
            Consultar servicio de grúa
            <Icon className="size-4" name="arrow-right" />
          </Link>
        </div>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-950">
                Planes y tarifas individuales
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Se muestran únicamente precios configurados por la empresa.
              </p>
            </div>
            <Link
              className="text-sm font-semibold text-blue-800 hover:underline"
              to="/planes"
            >
              Ver planes y tarifas
            </Link>
          </div>
          {membershipError && (
            <p className="mt-4 text-sm text-amber-800">{membershipError}</p>
          )}
          {rates.length > 0 && (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rates.map((rate) => (
                <li className="rounded-xl bg-slate-50 p-4" key={rate.id}>
                  <p className="text-sm font-medium text-slate-800">
                    {rate.district || rate.province || 'Tarifa general'}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-950">
                    {rate.currency} {Number(rate.price).toFixed(2)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  )
}

function SummaryCard({ description, icon, title, value }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-800">
          <Icon name={icon} />
        </span>
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
      </div>
      <p className="mt-5 text-base font-semibold text-slate-900">{value}</p>
      <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
    </article>
  )
}

export default CustomerDashboardPage
