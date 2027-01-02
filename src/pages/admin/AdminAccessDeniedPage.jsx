import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import Icon from '../../components/ui/Icon.jsx'
import { signOutCustomer } from '../../services/authService.js'

function AdminAccessDeniedPage() {
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState('')
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setErrorMessage('')
    setSigningOut(true)
    try {
      await signOutCustomer()
      navigate('/', { replace: true })
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo cerrar la sesión. Inténtalo nuevamente.',
      )
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <main className="admin-shell grid min-h-screen place-items-center bg-slate-50 px-5 py-12">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm sm:p-9">
        <BrandLogo className="mb-6" size="sm" />
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-amber-50 text-amber-700">
          <Icon name="shield" />
        </span>
        <p className="section-eyebrow mt-6">Acceso restringido</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
          Tu cuenta no tiene acceso administrativo
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Para proteger el panel, se requiere el rol `admin` en los metadatos
          seguros de Supabase. Los datos editables del perfil no conceden
          privilegios administrativos.
        </p>
        {errorMessage && (
          <p
            aria-live="polite"
            className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            to="/"
          >
            <Icon className="size-4" name="arrow-left" />
            Ir al portal
          </Link>
          <button
            className="min-h-11 rounded-lg bg-slate-950 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            disabled={signingOut}
            onClick={handleSignOut}
            type="button"
          >
            {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
          </button>
        </div>
      </section>
    </main>
  )
}

export default AdminAccessDeniedPage
