import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

function getConfigurationError() {
  if (!supabaseUrl && !supabaseAnonKey) {
    return 'Supabase no está configurado. Define VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env.local.'
  }

  if (!supabaseUrl || !supabaseAnonKey) {
    return 'La configuración de Supabase está incompleta. Revisa VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env.local.'
  }

  try {
    const parsedUrl = new URL(supabaseUrl)
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return 'La URL de Supabase debe usar HTTPS o HTTP.'
    }
  } catch {
    return 'La URL de Supabase no tiene un formato válido.'
  }

  return null
}

export const supabaseConfigError = getConfigurationError()
export const supabaseClient = supabaseConfigError
  ? null
  : createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
