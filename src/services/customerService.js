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

export async function getCustomerProfile() {
  const client = getClient()
  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser()

  if (authError) throw authError
  if (!user) throw new Error('Inicia sesión para consultar tu perfil.')

  const { data, error } = await client
    .from('profiles')
    .select('full_name, phone')
    .eq('id', user.id)
    .maybeSingle()

  if (error) {
    throw new Error(`No se pudo cargar tu perfil: ${error.message}`)
  }
  if (!data) {
    throw new Error(
      'No encontramos tu perfil. Aplica la migración inicial de Supabase y vuelve a cargar la página.',
    )
  }

  return data
}
