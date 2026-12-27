import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import {
  getAuthErrorMessage,
  signOutCustomer,
} from '../../services/authService.js'

function CustomerAccountActions({ compact = false, onNavigate }) {
  const { loading, session } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const user = session?.user
  const fullName = user?.user_metadata?.full_name
  const displayName =
    (typeof fullName === 'string' && fullName.trim()) ||
    user?.email ||
    'Mi cuenta'

  async function handleSignOut() {
    setSignOutError('')
    setSigningOut(true)
    try {
      await signOutCustomer()
      onNavigate?.()
    } catch (error) {
      setSignOutError(getAuthErrorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="min-w-0">
      <div
        className={
          compact
            ? 'flex items-center gap-2'
            : 'flex flex-col gap-2 sm:flex-row sm:items-center'
        }
      >
        {loading ? (
          <span
            aria-label="Comprobando sesión"
            className="h-10 w-28 animate-pulse rounded-xl bg-slate-100"
            role="status"
          />
        ) : user ? (
          <>
            <Link
              aria-label={`Abrir cuenta de ${displayName}`}
              className="customer-action customer-action--secondary min-h-10 min-w-0 px-2.5 sm:px-3"
              onClick={onNavigate}
              to="/dashboard"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-rose-50 text-blue-800">
                <Icon className="size-4" name="user" />
              </span>
              <span className="hidden max-w-40 truncate text-sm sm:inline">
                {displayName}
              </span>
            </Link>
            <button
              aria-busy={signingOut}
              aria-label={signingOut ? 'Cerrando sesión' : 'Cerrar sesión'}
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:-translate-y-0.5 hover:border-rose-200 hover:bg-rose-50 hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:cursor-wait disabled:opacity-60"
              disabled={signingOut}
              onClick={handleSignOut}
              title="Cerrar sesión"
              type="button"
            >
              <Icon className="size-4" name="log-out" />
            </button>
          </>
        ) : compact ? (
          <Link
            className="customer-action customer-action--secondary min-h-10 px-3 text-xs"
            onClick={onNavigate}
            to="/acceso"
          >
            Iniciar sesión
          </Link>
        ) : (
          <>
            <Link
              className="customer-action customer-action--secondary min-h-10 px-4 text-sm"
              onClick={onNavigate}
              to="/acceso"
            >
              Iniciar sesión
            </Link>
            <Link
              className="customer-action customer-action--primary min-h-10 px-4 text-sm"
              onClick={onNavigate}
              to="/registro"
            >
              Crear cuenta
            </Link>
          </>
        )}
      </div>
      {signOutError && (
        <p
          aria-live="polite"
          className="mt-2 max-w-sm rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-800"
          role="alert"
        >
          {signOutError}
        </p>
      )}
    </div>
  )
}

export default CustomerAccountActions
