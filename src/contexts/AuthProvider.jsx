import { useEffect, useState } from 'react'
import AuthContext from './AuthContext.js'

function getErrorMessage(error) {
  return error instanceof Error
    ? error.message
    : 'No se pudo verificar la sesión. Inténtalo nuevamente.'
}

function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState(null)
  const [isConfigured, setIsConfigured] = useState(false)
  const [configError, setConfigError] = useState(null)

  useEffect(() => {
    let active = true
    let subscription

    async function initializeAuth() {
      try {
        const {
          supabaseClient,
          supabaseConfigError: configurationError,
        } = await import('../lib/supabaseClient.js')
        if (!active) return

        setIsConfigured(Boolean(supabaseClient))
        setConfigError(configurationError)

        if (!supabaseClient) return

        const {
          data: { subscription: authSubscription },
        } = supabaseClient.auth.onAuthStateChange((_event, nextSession) => {
          if (!active) return
          setSession(nextSession)
          setAuthError(null)
          setLoading(false)
        })
        subscription = authSubscription

        const { data, error } = await supabaseClient.auth.getSession()
        if (error) throw error
        if (!active) return
        setSession(data.session)
      } catch (error) {
        if (!active) return
        setAuthError(getErrorMessage(error))
      } finally {
        if (active) setLoading(false)
      }
    }

    initializeAuth()

    return () => {
      active = false
      subscription?.unsubscribe()
    }
  }, [])

  return (
    <AuthContext.Provider
      value={{
        authError,
        configError,
        isConfigured,
        loading,
        session,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export default AuthProvider
