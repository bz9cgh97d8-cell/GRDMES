import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import Icon from '../../components/ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import {
  getAuthErrorMessage,
  registerCustomer,
  signInCustomer,
} from '../../services/authService.js'

function CustomerAuthPage({ mode }) {
  const isRegister = mode === 'register'
  const { authError, configError, isConfigured, loading, session } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const redirectPath =
    location.state?.returnTo === '/dashboard/solicitar'
      ? location.state.returnTo
      : '/dashboard'
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  if (loading) {
    return <LoadingPage message="Verificando tu cuenta..." />
  }

  if (session) {
    return <Navigate replace to={redirectPath} />
  }

  async function handleSubmit(event, registering) {
    event.preventDefault()
    setFormError('')
    setSuccessMessage('')
    setSubmitting(true)

    try {
      if (registering) {
        const result = await registerCustomer({ email, fullName, password })
        if (result.session) {
          navigate(redirectPath, { replace: true })
        } else {
          setSuccessMessage(
            'Tu cuenta se creó. Revisa tu correo para confirmar la dirección antes de iniciar sesión.',
          )
        }
      } else {
        await signInCustomer({ email, password })
        navigate(redirectPath, { replace: true })
      }
    } catch (error) {
      setFormError(getAuthErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page-background flex min-h-screen items-center justify-center px-5 py-12">
      <div className="auth-page-shell w-full max-w-md">
        <Link
          aria-label="Volver al inicio"
          className="mx-auto mb-8 flex w-fit"
          to="/"
        >
          <BrandLogo />
        </Link>

        <div
          className={`auth-flip-card ${isRegister ? 'auth-flip-card--register' : ''}`}
        >
          <AuthPanelFace
            authError={authError}
            authLocationState={location.state}
            configError={configError}
            email={email}
            formError={formError}
            fullName={fullName}
            isActive={!isRegister}
            isConfigured={isConfigured}
            mode="login"
            onEmailChange={setEmail}
            onFullNameChange={setFullName}
            onPasswordChange={setPassword}
            onSubmit={handleSubmit}
            password={password}
            submitting={submitting}
            successMessage={successMessage}
          />
          <AuthPanelFace
            authError={authError}
            authLocationState={location.state}
            configError={configError}
            email={email}
            formError={formError}
            fullName={fullName}
            isActive={isRegister}
            isConfigured={isConfigured}
            mode="register"
            onEmailChange={setEmail}
            onFullNameChange={setFullName}
            onPasswordChange={setPassword}
            onSubmit={handleSubmit}
            password={password}
            submitting={submitting}
            successMessage={successMessage}
          />
        </div>
      </div>
    </main>
  )
}

function AuthPanelFace({
  authError,
  authLocationState,
  configError,
  email,
  formError,
  fullName,
  isActive,
  isConfigured,
  mode,
  onEmailChange,
  onFullNameChange,
  onPasswordChange,
  onSubmit,
  password,
  submitting,
  successMessage,
}) {
  const isRegister = mode === 'register'

  return (
    <section
      aria-hidden={!isActive}
      className={`auth-panel auth-panel-face ${isRegister ? 'auth-panel-face--back' : ''} rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8`}
      inert={!isActive}
    >
      <Link
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 transition hover:text-blue-800"
        to="/"
        tabIndex={isActive ? undefined : -1}
      >
        <Icon className="size-4" name="arrow-left" />
        Volver al portal
      </Link>

      <nav
        aria-label="Acceso de clientes"
        className="auth-mode-switch mt-7"
      >
        <span
          aria-hidden="true"
          className={`auth-mode-switch__indicator ${isRegister ? 'auth-mode-switch__indicator--register' : ''}`}
        />
        <Link
          aria-current={isActive && !isRegister ? 'page' : undefined}
          className={`auth-mode-switch__link ${!isRegister ? 'auth-mode-switch__link--active' : ''}`}
          state={authLocationState}
          tabIndex={isActive ? undefined : -1}
          to="/acceso"
        >
          Iniciar sesión
        </Link>
        <Link
          aria-current={isActive && isRegister ? 'page' : undefined}
          className={`auth-mode-switch__link ${isRegister ? 'auth-mode-switch__link--active' : ''}`}
          state={authLocationState}
          tabIndex={isActive ? undefined : -1}
          to="/registro"
        >
          Crear cuenta
        </Link>
      </nav>

      <p className="section-eyebrow mt-8">
        {isRegister ? 'Crear cuenta' : 'Área de clientes'}
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        {isRegister ? 'Regístrate' : 'Inicia sesión'}
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        {isRegister
          ? 'Crea tu cuenta para prepararte para solicitar el servicio de grúa.'
          : 'Ingresa para consultar tu cuenta, membresía y solicitudes de asistencia.'}
      </p>

      {authError && <Alert kind="error" message={authError} />}
      {!isConfigured && <Alert kind="info" message={configError} />}
      {formError && <Alert kind="error" message={formError} />}
      {successMessage && <Alert kind="success" message={successMessage} />}

      <form
        className="mt-7 space-y-5"
        onSubmit={(event) => onSubmit(event, isRegister)}
      >
        {isRegister && (
          <label className="block text-sm font-medium text-slate-700">
            Nombre completo
            <input
              autoComplete="name"
              className="auth-input"
              maxLength={100}
              onChange={(event) => onFullNameChange(event.target.value)}
              required
              value={fullName}
            />
          </label>
        )}

        <label className="block text-sm font-medium text-slate-700">
          Correo electrónico
          <input
            autoComplete="email"
            className="auth-input"
            onChange={(event) => onEmailChange(event.target.value)}
            required
            type="email"
            value={email}
          />
        </label>

        <label className="block text-sm font-medium text-slate-700">
          Contraseña
          <input
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            className="auth-input"
            minLength={8}
            onChange={(event) => onPasswordChange(event.target.value)}
            required
            type="password"
            value={password}
          />
          {isRegister && (
            <span className="mt-1.5 block text-xs font-normal text-slate-500">
              Usa al menos 8 caracteres.
            </span>
          )}
        </label>

        <button
          aria-busy={submitting}
          className="auth-submit-button inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 text-sm font-semibold text-white transition hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          disabled={!isConfigured || submitting}
          type="submit"
        >
          {submitting
            ? 'Procesando...'
            : isRegister
              ? 'Crear cuenta'
              : 'Iniciar sesión'}
          {!submitting && (
            <Icon className="auth-submit-icon size-4" name="arrow-right" />
          )}
        </button>
      </form>
    </section>
  )
}

function Alert({ kind, message }) {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800',
    info: 'border-blue-200 bg-blue-50 text-blue-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  }

  return (
    <p
      aria-live="polite"
      className={`mt-5 rounded-lg border px-3.5 py-3 text-sm leading-5 ${styles[kind]}`}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      {message}
    </p>
  )
}

export function LoadingPage({ message }) {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
      <p aria-live="polite" className="text-sm font-medium text-slate-600">
        {message}
      </p>
    </main>
  )
}

export default CustomerAuthPage
