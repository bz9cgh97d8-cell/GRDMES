import {
  supabaseClient,
  supabaseConfigError,
} from '../lib/supabaseClient.js'

function getClient() {
  if (!supabaseClient) {
    throw new Error(supabaseConfigError)
  }
  return supabaseClient
}

export function getAuthErrorMessage(error) {
  if (
    error &&
    typeof error === 'object' &&
    (error.code === 'invalid_credentials' ||
      (typeof error.message === 'string' &&
        error.message.toLowerCase().includes('invalid login credentials')))
  ) {
    return 'Correo electrónico o contraseña incorrectos.'
  }

  if (
    error &&
    typeof error === 'object' &&
    (error.code === 'email_not_confirmed' ||
      error.message === 'Email not confirmed')
  ) {
    return 'Esta cuenta todavía aparece sin confirmar en Supabase. Confírmala desde Authentication > Users; desactivar la confirmación no actualiza usuarios creados anteriormente. Después podrás iniciar sesión.'
  }

  return error instanceof Error
    ? error.message
    : 'No se pudo completar la operación. Inténtalo nuevamente.'
}

export async function registerCustomer({ email, fullName, password }) {
  const client = getClient()
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName.trim(),
      },
    },
  })

  if (error) throw error
  return data
}

export async function signInCustomer({ email, password }) {
  const client = getClient()
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  })

  if (error) throw error
  return data
}

export async function signOutCustomer() {
  const client = getClient()
  const { error } = await client.auth.signOut()

  if (error) throw error
}
