export const gpsSignalDelayedMs = 20_000
export const gpsSignalStaleMs = 60_000
const gpsSignalClockSkewToleranceMs = 10_000

export function getOperatorGpsSignal(operator, now) {
  const lastHeartbeatAt = Date.parse(operator.last_heartbeat_at || '')
  const age = now - lastHeartbeatAt
  if (
    !Number.isFinite(lastHeartbeatAt) ||
    age < -gpsSignalClockSkewToleranceMs ||
    age >= gpsSignalStaleMs
  ) {
    return 'stale'
  }
  if (operator.gps_active === false) return 'gps-disabled'
  if (operator.gps_active !== true) return 'stale'
  if (age >= gpsSignalDelayedMs) return 'delayed'
  return 'active'
}

export function getGpsSignalLabel(signal) {
  switch (signal) {
    case 'active':
      return 'Operador activo'
    case 'delayed':
      return 'Señal retrasada'
    case 'gps-disabled':
      return 'GPS desactivado'
    default:
      return 'Ubicación desactualizada'
  }
}

export function getGpsSignalColor(signal) {
  switch (signal) {
    case 'active':
      return '#15803d'
    case 'delayed':
      return '#d97706'
    case 'gps-disabled':
      return '#dc2626'
    default:
      return '#64748b'
  }
}

export function getGpsSignalReason(operator, now) {
  const heartbeatAt = Date.parse(operator.last_heartbeat_at || '')
  if (!Number.isFinite(heartbeatAt)) {
    return 'No hay una señal de actividad confirmada por Supabase.'
  }

  const age = now - heartbeatAt
  if (age < -gpsSignalClockSkewToleranceMs) {
    return 'La hora de la señal está adelantada respecto al panel.'
  }
  if (age >= gpsSignalStaleMs) {
    return 'No hubo comunicación confirmada durante más de 60 segundos.'
  }
  if (operator.gps_active === false) {
    return 'El dispositivo confirmó que el GPS está desactivado.'
  }
  if (operator.gps_active !== true) {
    return 'Supabase no tiene una confirmación válida del estado GPS.'
  }
  if (age >= gpsSignalDelayedMs) {
    return 'La última señal confirmada tiene entre 20 y 60 segundos.'
  }
  return 'GPS habilitado y heartbeat reciente confirmado por Supabase.'
}

export function getNextGpsSignalTransitionAt(operator, now) {
  const heartbeatAt = Date.parse(operator.last_heartbeat_at || '')
  if (!Number.isFinite(heartbeatAt)) return null

  const age = now - heartbeatAt
  if (
    age < -gpsSignalClockSkewToleranceMs ||
    age >= gpsSignalStaleMs ||
    (operator.gps_active !== true && operator.gps_active !== false)
  ) {
    return null
  }

  const threshold =
    operator.gps_active === false || age >= gpsSignalDelayedMs
      ? gpsSignalStaleMs
      : gpsSignalDelayedMs
  const nextTransitionAt = heartbeatAt + threshold
  return nextTransitionAt > now ? nextTransitionAt : null
}
