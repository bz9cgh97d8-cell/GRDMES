import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import Icon from '../../components/ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import {
  getAuthErrorMessage,
  signInCustomer,
} from '../../services/authService.js'

function AdminLoginPage() {
  const { authError, configError, isConfigured, loading, session } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  if (loading) {
    return <AdminStatus message="Verificando sesión..." />
  }

  if (session) {
    return <Navigate replace to="/admin" />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')
    setSubmitting(true)

    try {
      await signInCustomer({ email, password })
      navigate('/admin', { replace: true })
    } catch (error) {
      setFormError(getAuthErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="admin-shell flex min-h-screen items-center justify-center bg-slate-50 px-5 py-12">
      <div className="w-full max-w-md">
        <Link
          aria-label="Volver al inicio"
          className="mx-auto mb-8 flex w-fit"
          to="/"
        >
          <BrandLogo subtitle="Panel administrativo" />
        </Link>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <Link
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 transition hover:text-blue-800"
            to="/"
          >
            <Icon className="size-4" name="arrow-left" />
            Volver al portal
          </Link>
          <p className="section-eyebrow mt-8">Acceso restringido</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            Panel administrativo
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Inicia sesión con una cuenta que tenga el rol administrativo
            asignado por el backend.
          </p>

          {authError && <AdminAlert message={authError} />}
          {!isConfigured && <AdminAlert message={configError} />}
          {formError && <AdminAlert message={formError} />}

          <form className="mt-7 space-y-5" onSubmit={handleSubmit}>
            <label className="block text-sm font-medium text-slate-700">
              Correo electrónico
              <input
                autoComplete="email"
                className="auth-input"
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Contraseña
              <input
                autoComplete="current-password"
                className="auth-input"
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </label>
            <button
              className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-slate-950 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950 disabled:cursor-not-allowed disabled:bg-slate-300"
              disabled={!isConfigured || submitting}
              type="submit"
            >
              {submitting ? 'Verificando...' : 'Entrar al panel'}
            </button>
          </form>

        </section>
      </div>
    </main>
  )
}

function AdminAlert({ message }) {
  return (
    <p
      aria-live="polite"
      className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm leading-5 text-red-800"
      role="alert"
    >
      {message}
    </p>
  )
}

export function AdminStatus({ message }) {
  return (
    <main className="admin-shell grid min-h-screen place-items-center bg-slate-50 px-5">
      <p aria-live="polite" className="text-sm font-medium text-slate-600">
        {message}
      </p>
    </main>
  )
}

export default AdminLoginPage
