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

function throwQueryError(error, action) {
  if (!error) return

  if (error.code === '42P01' || error.code === 'PGRST205') {
    throw new Error(
      'La base de datos todavía no está instalada. Aplica la migración inicial de Supabase antes de administrar solicitudes.',
    )
  }

  throw new Error(`${action}: ${error.message}`)
}

function isMissingAcceptanceFieldError(error) {
  const message =
    typeof error?.message === 'string' ? error.message.toLowerCase() : ''
  if (!['accepted_by', 'accepted_at'].some((field) => message.includes(field))) {
    return false
  }

  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /does not exist|schema cache|could not find/i.test(message)
  )
}

export async function createTowRequest({
  customerId,
  customerPhone,
  destinationAddress,
  destinationLocation,
  notes,
  pickupAddress,
  pickupLocation,
  pickupProvince,
  pickupDistrict,
  membershipId,
  vehicleMake,
  vehicleModel,
  vehiclePlate,
}) {
  const client = getClient()
  const { data, error } = await client
    .rpc('create_tow_request', {
      p_customer_phone: customerPhone.trim(),
      p_destination_address: destinationAddress.trim() || null,
      p_destination_latitude: destinationLocation?.[1] ?? null,
      p_destination_longitude: destinationLocation?.[0] ?? null,
      p_pickup_latitude: pickupLocation?.[1] ?? null,
      p_pickup_longitude: pickupLocation?.[0] ?? null,
      p_pickup_province: pickupProvince,
      p_pickup_district: pickupDistrict,
      p_membership_id: membershipId || null,
      p_notes: notes.trim() || null,
      p_pickup_address: pickupAddress.trim() || null,
      p_vehicle_make: vehicleMake.trim() || null,
      p_vehicle_model: vehicleModel.trim() || null,
      p_vehicle_plate: vehiclePlate.trim() || null,
    })
    .single()

  throwQueryError(error, 'No se pudo crear la solicitud')
  if (!data || data.customer_id !== customerId) {
    throw new Error('La respuesta de la solicitud no coincide con tu cuenta.')
  }
  return data
}

export async function getTowPriceQuote({
  destinationLocation,
  pickupLocation,
  pickupDistrict,
  pickupProvince,
}) {
  const client = getClient()
  const { data, error } = await client
    .rpc('calculate_tow_price', {
      p_destination_latitude: destinationLocation?.[1] ?? null,
      p_destination_longitude: destinationLocation?.[0] ?? null,
      p_pickup_latitude: pickupLocation?.[1] ?? null,
      p_pickup_longitude: pickupLocation?.[0] ?? null,
      p_province: pickupProvince,
      p_district: pickupDistrict,
    })
    .single()

  throwQueryError(error, 'No se pudo calcular la tarifa')
  if (
    !data ||
    typeof data.pickup_within_coverage !== 'boolean' ||
    typeof data.destination_within_coverage !== 'boolean' ||
    typeof data.requires_additional_quote !== 'boolean' ||
    !Number.isFinite(Number(data.base_amount)) ||
    data.currency !== 'USD'
  ) {
    throw new Error('La respuesta de la tarifa no tiene un formato válido.')
  }

  return {
    ...data,
    base_amount: Number(data.base_amount),
  }
}

export async function getNearbyOperatorEstimates(pickupLocation) {
  const client = getClient()
  const { data, error } = await client.functions.invoke('nearby-operators', {
    body: {
      latitude: pickupLocation[1],
      longitude: pickupLocation[0],
    },
  })

  if (error) {
    throw new Error(`No se pudieron consultar los operadores cercanos: ${error.message}`)
  }
  if (
    !data ||
    !Array.isArray(data.estimates) ||
    typeof data.status !== 'string'
  ) {
    throw new Error('La respuesta de operadores cercanos no es válida.')
  }
  return data
}

export async function getCustomerTowRequests(customerId) {
  const client = getClient()
  const { data, error } = await client
    .from('service_requests')
    .select(
      'id, request_number, vehicle_make, vehicle_model, vehicle_plate, customer_phone, pickup_latitude, pickup_longitude, pickup_address, destination_address, destination_latitude, destination_longitude, notes, status, assigned_operator_id, pickup_within_coverage, destination_within_coverage, requires_additional_quote, quote_status, quoted_base_amount, quoted_total_amount, quote_currency, created_at, updated_at',
    )
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(50)

  throwQueryError(error, 'No se pudo cargar tu historial de grúas')
  return data
}

export async function getCustomerTowRequest(customerId, requestId) {
  const client = getClient()
  const { data, error } = await client
    .from('service_requests')
    .select(
      'id, request_number, status, assigned_operator_id, pickup_latitude, pickup_longitude, destination_latitude, destination_longitude, pickup_within_coverage, destination_within_coverage, requires_additional_quote, quote_status, quoted_base_amount, quoted_total_amount, quote_currency, created_at, updated_at',
    )
    .eq('customer_id', customerId)
    .eq('id', requestId)
    .maybeSingle()

  throwQueryError(error, 'No se pudo cargar el estado de tu solicitud')
  return data
}

export async function getRequestOperatorLocation(serviceRequestId) {
  const client = getClient()
  const { data, error } = await client
    .from('service_tracking')
    .select('latitude, longitude, observed_at')
    .eq('service_request_id', serviceRequestId)
    .order('observed_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  throwQueryError(error, 'No se pudo cargar la ubicación del operador')
  return data
}

export async function getAdminTowRequests({ includeAcceptance = true } = {}) {
  const client = getClient()
  const fields = [
    'id, request_number, customer_id, customer_phone, vehicle_make, vehicle_model, vehicle_plate, pickup_province, pickup_district, pickup_address, pickup_latitude, pickup_longitude, destination_address, destination_latitude, destination_longitude, notes, status, assigned_operator_id, pickup_within_coverage, destination_within_coverage, requires_additional_quote, quote_status, quoted_base_amount, quoted_total_amount, quote_currency',
    includeAcceptance ? 'accepted_by, accepted_at' : null,
    'cancellation_reason, created_at, updated_at',
  ]
    .filter(Boolean)
    .join(', ')
  let result = await client
    .from('service_requests')
    .select(fields)
    .order('created_at', { ascending: false })
    .limit(200)

  if (includeAcceptance && isMissingAcceptanceFieldError(result.error)) {
    result = await client
      .from('service_requests')
      .select(
        'id, request_number, customer_id, customer_phone, vehicle_make, vehicle_model, vehicle_plate, pickup_province, pickup_district, pickup_address, pickup_latitude, pickup_longitude, destination_address, destination_latitude, destination_longitude, notes, status, assigned_operator_id, pickup_within_coverage, destination_within_coverage, requires_additional_quote, quote_status, quoted_base_amount, quoted_total_amount, quote_currency, cancellation_reason, created_at, updated_at',
      )
      .order('created_at', { ascending: false })
      .limit(200)
    throwQueryError(result.error, 'No se pudieron cargar las solicitudes')
    return result.data
  }

  throwQueryError(result.error, 'No se pudieron cargar las solicitudes')
  return result.data
}

export async function getAdminRequestLookups(customerIds) {
  const client = getClient()
  const [profilesResult, operatorsResult] = await Promise.all([
    customerIds.length
      ? client
          .from('profiles')
          .select('id, full_name')
          .in('id', customerIds)
      : Promise.resolve({ data: [], error: null }),
    client
      .from('operators')
      .select('id, user_id, full_name, phone, availability, province, district, last_seen_at, current_latitude, current_longitude, operator_vehicles(vehicle_type)')
      .order('full_name')
      .limit(200),
  ])

  throwQueryError(profilesResult.error, 'No se pudieron cargar los clientes')
  throwQueryError(operatorsResult.error, 'No se pudieron cargar los operadores')

  return {
    operators: operatorsResult.data,
    profiles: profilesResult.data,
  }
}

export async function updateTowRequest({
  cancellationReason,
  requestId,
  status,
  operatorId,
}) {
  const client = getClient()
  if (operatorId !== undefined) {
    const { data, error } = await client.rpc('assign_service_request', {
      p_operator_id: operatorId,
      p_service_request_id: requestId,
    })
    throwQueryError(error, 'No se pudo asignar el operador')
    return data
  }

  const { data, error } = await client.rpc('set_service_request_status', {
    p_cancellation_reason: cancellationReason || null,
    p_service_request_id: requestId,
    p_status: status,
  })

  throwQueryError(error, 'No se pudo actualizar la solicitud')
  return data
}

export async function updateOperatorRequestStatus(requestId, status) {
  const client = getClient()
  const { data, error } = await client.rpc(
    'operator_update_service_request_status',
    {
      p_service_request_id: requestId,
      p_status: status,
    },
  )

  throwQueryError(error, 'No se pudo actualizar el estado de la asistencia')
  return data
}

function isRouteCoordinatePair(value) {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    Number.isFinite(value[0]) &&
    value[0] >= -180 &&
    value[0] <= 180 &&
    Number.isFinite(value[1]) &&
    value[1] >= -90 &&
    value[1] <= 90
  )
}

function isOsrmRouteLeg(value) {
  return (
    value &&
    Number.isFinite(value.distanceMeters) &&
    value.distanceMeters >= 0 &&
    Number.isFinite(value.durationSeconds) &&
    value.durationSeconds >= 0 &&
    value.geometry?.type === 'LineString' &&
    Array.isArray(value.geometry.coordinates) &&
    value.geometry.coordinates.length >= 2 &&
    value.geometry.coordinates.every(isRouteCoordinatePair)
  )
}

export async function getOperatorEta(requestId) {
  const client = getClient()
  const { data, error } = await client.functions.invoke('operator-eta', {
    body: { requestId },
  })

  throwQueryError(error, 'No se pudo consultar la llegada estimada')
  if (data?.status === 'unavailable' && typeof data.reason === 'string') {
    return data
  }
  if (
    data?.status !== 'available' ||
    data.provider !== 'OSRM' ||
    !isOsrmRouteLeg(data.legs?.operatorToPickup) ||
    !isOsrmRouteLeg(data.legs?.pickupToDestination) ||
    !Number.isFinite(data.totalDistanceMeters) ||
    !Number.isFinite(data.totalDurationSeconds) ||
    data.totalDistanceMeters !==
      data.legs.operatorToPickup.distanceMeters +
        data.legs.pickupToDestination.distanceMeters ||
    data.totalDurationSeconds !==
      data.legs.operatorToPickup.durationSeconds +
        data.legs.pickupToDestination.durationSeconds ||
    !isRouteCoordinatePair(data.operatorCoordinates) ||
    !isRouteCoordinatePair(data.pickupCoordinates) ||
    !isRouteCoordinatePair(data.destinationCoordinates) ||
    typeof data.operatorLocationObservedAt !== 'string' ||
    typeof data.calculatedAt !== 'string'
  ) {
    throw new Error('El backend devolvió una ruta OSRM incompleta o inválida.')
  }
  return data
}

export async function getCoverageZone() {
  const client = getClient()
  const { data, error } = await client
    .from('service_coverage_zones')
    .select('id, name, coverage_geojson, is_active, updated_at')
    .eq('id', 'panama-city')
    .single()

  throwQueryError(error, 'No se pudo cargar el polígono de cobertura')
  return data
}

export async function saveCoverageZone(coverageGeojson) {
  const client = getClient()
  const { data, error } = await client
    .from('service_coverage_zones')
    .update({
      coverage_geojson: coverageGeojson,
      is_active: true,
    })
    .eq('id', 'panama-city')
    .select('id, name, coverage_geojson, is_active, updated_at')
    .single()

  throwQueryError(error, 'No se pudo guardar el polígono de cobertura')
  return data
}

export function subscribeToCustomerTowRequests(customerId, onChange) {
  const client = getClient()

  return client
    .channel(`customer-tow-requests-${customerId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        filter: `customer_id=eq.${customerId}`,
        schema: 'public',
        table: 'service_requests',
      },
      onChange,
    )
    .subscribe()
}

export function subscribeToAdminTowRequests(onChange, onStatusChange = () => {}) {
  const client = getClient()

  return client
    .channel('admin-tow-requests')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'service_requests' },
      onChange,
    )
    .subscribe(onStatusChange)
}

export function subscribeToAdminOperatorLocations(onChange, onStatusChange = () => {}) {
  const client = getClient()
  return client
    .channel('admin-operator-locations')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'operators' },
      onChange,
    )
    .subscribe(onStatusChange)
}

export function subscribeToAdminOperatorGps(onChange, onStatusChange = () => {}) {
  const client = getClient()
  return client
    .channel('admin-operator-gps')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'operators' },
      onChange,
    )
    .subscribe(onStatusChange)
}

export function subscribeToOperatorRequests(operatorId, onChange) {
  const client = getClient()
  return client
    .channel(`operator-service-requests-${operatorId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        filter: `assigned_operator_id=eq.${operatorId}`,
        schema: 'public',
        table: 'service_requests',
      },
      onChange,
    )
    .subscribe()
}

export function subscribeToRequestTracking(serviceRequestId, onChange) {
  const client = getClient()
  return client
    .channel(`service-tracking-${serviceRequestId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        filter: `service_request_id=eq.${serviceRequestId}`,
        schema: 'public',
        table: 'service_tracking',
      },
      onChange,
    )
    .subscribe()
}

export async function getCustomerMemberships(customerId) {
  const client = getClient()
  const { data, error } = await client
    .from('memberships')
    .select(
      'id, status, starts_at, expires_at, assists_included, assists_available, assists_used, membership_plans(name, price, duration_days)',
    )
    .eq('customer_id', customerId)
    .eq('status', 'active')
    .lte('starts_at', new Date().toISOString())
    .gt('expires_at', new Date().toISOString())
    .gt('assists_available', 0)
    .order('expires_at', { ascending: false })

  throwQueryError(error, 'No se pudieron cargar tus membresías')
  return data
}

export async function getCustomerMembershipOverview(customerId) {
  const client = getClient()
  const [membershipResult, ratesResult] = await Promise.all([
    client
      .from('memberships')
      .select(
        'id, status, starts_at, expires_at, assists_included, assists_available, assists_used, membership_plans(name)',
      )
      .eq('customer_id', customerId)
      .order('purchased_at', { ascending: false })
      .limit(5),
    client
      .from('service_rates')
      .select('id, province, district, price, currency, effective_from, effective_until')
      .eq('is_active', true)
      .is('province', null)
      .is('district', null)
      .lte('effective_from', new Date().toISOString())
      .or(`effective_until.is.null,effective_until.gt.${new Date().toISOString()}`)
      .order('province')
      .order('district'),
  ])

  throwQueryError(membershipResult.error, 'No se pudieron cargar tus membresías')
  throwQueryError(ratesResult.error, 'No se pudieron cargar las tarifas')
  return { memberships: membershipResult.data, rates: ratesResult.data }
}

const publicCatalogCacheDuration = 60_000
let publicCatalogCache = null
let publicCatalogCacheTime = 0
let publicCatalogRequest = null

export function getPublicPlansAndRates() {
  if (
    publicCatalogCache &&
    Date.now() - publicCatalogCacheTime < publicCatalogCacheDuration
  ) {
    return Promise.resolve(publicCatalogCache)
  }
  if (publicCatalogRequest) return publicCatalogRequest

  const client = getClient()
  const now = new Date().toISOString()
  publicCatalogRequest = Promise.all([
    client
      .from('membership_plans')
      .select('id, name, price, duration_days, included_tows, conditions')
      .eq('is_active', true)
      .order('price'),
    client
      .from('service_rates')
      .select('id, province, district, price, currency, effective_from, effective_until')
      .eq('is_active', true)
      .is('province', null)
      .is('district', null)
      .lte('effective_from', now)
      .or(`effective_until.is.null,effective_until.gt.${now}`)
      .order('province')
      .order('district'),
  ])
    .then(([plansResult, ratesResult]) => {
      throwQueryError(plansResult.error, 'No se pudieron cargar los planes')
      throwQueryError(ratesResult.error, 'No se pudieron cargar las tarifas')
      publicCatalogCache = {
        plans: plansResult.data,
        rates: ratesResult.data,
      }
      publicCatalogCacheTime = Date.now()
      return publicCatalogCache
    })
    .finally(() => {
      publicCatalogRequest = null
    })

  return publicCatalogRequest
}

export async function getAdminMembershipData() {
  const client = getClient()
  const [plansResult, membershipsResult] = await Promise.all([
    client
      .from('membership_plans')
      .select('*')
      .order('created_at', { ascending: false }),
    client
      .from('memberships')
      .select(
        'id, customer_id, status, starts_at, expires_at, assists_included, assists_available, assists_used, membership_plans(name)',
      )
      .order('created_at', { ascending: false })
      .limit(200),
  ])
  throwQueryError(plansResult.error, 'No se pudieron cargar los planes')
  throwQueryError(membershipsResult.error, 'No se pudieron cargar las membresías')
  const customerIds = [
    ...new Set(membershipsResult.data.map((membership) => membership.customer_id)),
  ]
  const profilesResult = customerIds.length
    ? await client.from('profiles').select('id, full_name').in('id', customerIds)
    : { data: [], error: null }
  throwQueryError(profilesResult.error, 'No se pudieron cargar los clientes')
  return {
    memberships: membershipsResult.data,
    plans: plansResult.data,
    profiles: profilesResult.data,
  }
}

export async function saveMembershipPlan(plan) {
  const client = getClient()
  const { id, ...values } = plan
  const result = id
    ? await client.from('membership_plans').update(values).eq('id', id).select().single()
    : await client.from('membership_plans').insert(values).select().single()
  throwQueryError(result.error, 'No se pudo guardar el plan')
  return result.data
}

export async function updateMembershipStatus(membershipId, status) {
  const client = getClient()
  const { data, error } = await client
    .from('memberships')
    .update({ status })
    .eq('id', membershipId)
    .select('id, status')
    .single()
  throwQueryError(error, 'No se pudo actualizar la membresía')
  return data
}

export async function getAdminRatesAndPayments() {
  const client = getClient()
  const [ratesResult, paymentsResult] = await Promise.all([
    client
      .from('service_rates')
      .select('*')
      .is('province', null)
      .is('district', null)
      .order('created_at', { ascending: false }),
    client
      .from('payments')
      .select('id, customer_id, membership_id, service_request_id, amount, currency, status, provider, provider_reference, created_at')
      .order('created_at', { ascending: false })
      .limit(200),
  ])
  throwQueryError(ratesResult.error, 'No se pudieron cargar las tarifas')
  throwQueryError(paymentsResult.error, 'No se pudieron cargar los pagos')
  return { payments: paymentsResult.data, rates: ratesResult.data }
}

export async function saveServiceRate(rate) {
  const client = getClient()
  const { id, ...values } = rate
  const result = id
    ? await client.from('service_rates').update(values).eq('id', id).select().single()
    : await client.from('service_rates').insert(values).select().single()
  throwQueryError(result.error, 'No se pudo guardar la tarifa')
  return result.data
}

export async function getAdminOperators() {
  const client = getClient()
  const { data, error } = await client
    .from('operators')
    .select('id, user_id, full_name, identification_number, phone, email, province, district, coverage_area, availability, last_seen_at, last_location_at, last_heartbeat_at, gps_active, current_latitude, current_longitude, operator_vehicles(id, plate, make, model)')
    .order('full_name')
  throwQueryError(error, 'No se pudieron cargar los operadores')
  return data
}

export async function getAdminOperatorAccounts() {
  const client = getClient()
  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, phone')
    .order('full_name')
  throwQueryError(error, 'No se pudieron cargar las cuentas existentes')
  return data
}

function throwOperatorSaveError(error, action) {
  if (!error) return
  const message = `${error.message || ''} ${error.details || ''}`.toLowerCase()
  if (error.code === '23505' && message.includes('operators_user_id_key')) {
    throw new Error(`${action}: esta cuenta ya está vinculada a otro operador.`)
  }
  if (error.code === '23505' && message.includes('operator_vehicles_plate_key')) {
    throw new Error(`${action}: la placa ya está registrada en otra grúa.`)
  }
  throwQueryError(error, action)
}

export async function saveOperator(operator) {
  const client = getClient()
  const {
    id,
    vehicleId,
    vehicleMake,
    vehicleModel,
    vehiclePlate,
  } = operator
  const plate = typeof vehiclePlate === 'string' ? vehiclePlate.trim() : ''
  if (!plate) {
    throw new Error('Ingresa la placa de la grúa.')
  }

  if (operator.user_id) {
    let accountQuery = client
      .from('operators')
      .select('id')
      .eq('user_id', operator.user_id)
    if (id) accountQuery = accountQuery.neq('id', id)
    const { data: linkedOperator, error: accountError } =
      await accountQuery.maybeSingle()
    throwQueryError(accountError, 'No se pudo validar la cuenta seleccionada')
    if (linkedOperator) {
      throw new Error('Esta cuenta ya está vinculada a otro operador.')
    }
  }

  const { data: existingVehicle, error: vehicleLookupError } = await client
    .from('operator_vehicles')
    .select('id')
    .eq('plate', plate)
    .maybeSingle()
  throwQueryError(vehicleLookupError, 'No se pudo validar la placa')
  if (existingVehicle && existingVehicle.id !== vehicleId) {
    throw new Error('La placa ya está registrada en otra grúa.')
  }

  const values = {
    user_id: operator.user_id || null,
    full_name: operator.full_name.trim(),
    identification_number: operator.identification_number.trim(),
    phone: operator.phone.trim(),
    email: operator.email?.trim() || null,
    province: operator.province.trim(),
    district: operator.district.trim() || null,
    coverage_area: operator.coverage_area.trim() || null,
    availability: operator.availability,
  }
  const result = id
    ? await client.from('operators').update(values).eq('id', id).select().single()
    : await client.from('operators').insert(values).select().single()
  throwOperatorSaveError(result.error, 'No se pudo guardar el operador')

  const vehicleValues = {
    make: vehicleMake?.trim() || null,
    model: vehicleModel?.trim() || null,
    plate,
  }
  if (vehicleId) {
    const { data: updatedVehicle, error } = await client
      .from('operator_vehicles')
      .update(vehicleValues)
      .eq('id', vehicleId)
      .eq('operator_id', result.data.id)
      .select('id')
      .maybeSingle()
    if (error) {
      throwOperatorSaveError(
        error,
        'El operador se guardó, pero no se pudo actualizar su grúa',
      )
    }
    if (!updatedVehicle) {
      throw new Error(
        'El operador se guardó, pero no se encontró la grúa asignada para actualizarla.',
      )
    }
  } else {
    const { error } = await client.from('operator_vehicles').insert({
      ...vehicleValues,
      operator_id: result.data.id,
      vehicle_type: 'tow_truck',
    })
    if (error) {
      throwOperatorSaveError(
        error,
        'El operador se guardó, pero no se pudo asignar la grúa',
      )
    }
  }

  return result.data
}

export async function getOperatorSession() {
  const client = getClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError) throw authError
  if (!authData.user) throw new Error('Inicia sesión como operador.')

  const { data, error } = await client
    .from('operators')
    .select('id, full_name, phone, availability, last_seen_at')
    .eq('user_id', authData.user.id)
    .maybeSingle()
  throwQueryError(error, 'No se pudo cargar el perfil de operador')
  if (!data) {
    throw new Error('Esta cuenta aún no está vinculada a un operador.')
  }
  return data
}

export async function setOperatorAvailability(status) {
  const client = getClient()
  const { data, error } = await client.rpc('set_operator_availability', {
    p_status: status,
  })
  throwQueryError(error, 'No se pudo cambiar tu disponibilidad')
  return data
}

export async function recordOperatorLocation(latitude, longitude, observedAt) {
  if (!Number.isFinite(observedAt)) {
    throw new Error('La lectura GPS no incluye una hora válida.')
  }
  const client = getClient()
  const { data, error } = await client.rpc('record_operator_location_fix', {
    p_latitude: latitude,
    p_longitude: longitude,
    p_observed_at: new Date(observedAt).toISOString(),
  })
  throwQueryError(error, 'No se pudo registrar tu ubicación GPS')
  return data
}

export async function getOperatorActiveRequests(operatorId) {
  const client = getClient()
  const { data, error } = await client
    .from('service_requests')
    .select('id, request_number, customer_phone, vehicle_make, vehicle_model, vehicle_plate, pickup_province, pickup_district, pickup_address, pickup_latitude, pickup_longitude, destination_address, destination_latitude, destination_longitude, status, created_at')
    .eq('assigned_operator_id', operatorId)
    .in('status', [
      'operator_assigned',
      'accepted',
      'picked_up',
      'delivered',
      'operator_en_route',
      'operator_on_site',
    ])
    .order('created_at', { ascending: false })
  throwQueryError(error, 'No se pudieron cargar tus servicios asignados')
  return data
}

export async function getAdminPayments() {
  const client = getClient()
  const { data, error } = await client
    .from('payments')
    .select('id, customer_id, membership_id, service_request_id, amount, currency, status, provider, provider_reference, created_at')
    .order('created_at', { ascending: false })
    .limit(200)
  throwQueryError(error, 'No se pudieron cargar los pagos')
  return data
}

export async function getAdminCustomers() {
  const client = getClient()
  const { data: customers, error: customerError } = await client
    .from('customers')
    .select('id, is_active, created_at')
    .order('created_at', { ascending: false })
    .limit(500)
  throwQueryError(customerError, 'No se pudieron cargar los clientes')
  if (customers.length === 0) return []

  const [profilesResult, membershipsResult, requestsResult] = await Promise.all([
    client
      .from('profiles')
      .select('id, full_name, phone')
      .in(
        'id',
        customers.map((customer) => customer.id),
      ),
    client
      .from('memberships')
      .select('id, customer_id, status, expires_at, assists_available, membership_plans(name)')
      .in(
        'customer_id',
        customers.map((customer) => customer.id),
      )
      .eq('status', 'active'),
    client
      .from('service_requests')
      .select('id, customer_id, status')
      .in(
        'customer_id',
        customers.map((customer) => customer.id),
      ),
  ])
  throwQueryError(profilesResult.error, 'No se pudieron cargar los perfiles')
  throwQueryError(membershipsResult.error, 'No se pudieron cargar las membresías')
  throwQueryError(requestsResult.error, 'No se pudieron cargar las solicitudes')

  const profilesById = new Map(
    profilesResult.data.map((profile) => [profile.id, profile]),
  )
  return customers.map((customer) => ({
    ...customer,
    profile: profilesById.get(customer.id),
    memberships: membershipsResult.data.filter(
      (membership) => membership.customer_id === customer.id,
    ),
    requestCount: requestsResult.data.filter(
      (request) => request.customer_id === customer.id,
    ).length,
  }))
}

export async function getAdminDashboardData(includeIncome = true) {
  const client = getClient()
  const gpsFreshnessCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString()
  const [
    customersResult,
    operatorsTotalResult,
    availableResult,
    busyResult,
    outOfServiceResult,
    pendingResult,
    activeResult,
    completedResult,
    membershipsResult,
    incomeResult,
    recentResult,
  ] = await Promise.all([
    client.from('customers').select('id', { count: 'exact', head: true }),
    client.from('operators').select('id', { count: 'exact', head: true }),
    client
      .from('operators')
      .select('id', { count: 'exact', head: true })
      .eq('availability', 'available')
      .gte('last_seen_at', gpsFreshnessCutoff),
    client
      .from('operators')
      .select('id', { count: 'exact', head: true })
      .eq('availability', 'busy')
      .gte('last_seen_at', gpsFreshnessCutoff),
    client
      .from('operators')
      .select('id', { count: 'exact', head: true })
      .eq('availability', 'out_of_service'),
    client
      .from('service_requests')
      .select('id', { count: 'exact', head: true })
      .in('status', ['received', 'pending_assignment']),
    client
      .from('service_requests')
      .select('id', { count: 'exact', head: true })
      .in('status', [
        'operator_assigned',
        'accepted',
        'picked_up',
        'delivered',
        'operator_en_route',
        'operator_on_site',
      ]),
    client
      .from('service_requests')
      .select('id', { count: 'exact', head: true })
      .in('status', ['completed', 'finalized']),
    client
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString()),
    includeIncome
      ? client.rpc('get_admin_income_total')
      : Promise.resolve({ data: null, error: null }),
    client
      .from('service_requests')
      .select(
        'id, request_number, customer_id, assigned_operator_id, status, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(8),
  ])

  const results = [
    [customersResult, 'No se pudieron consultar los clientes'],
    [operatorsTotalResult, 'No se pudieron consultar los operadores'],
    [availableResult, 'No se pudo consultar la disponibilidad'],
    [busyResult, 'No se pudieron consultar los operadores ocupados'],
    [outOfServiceResult, 'No se pudieron consultar los operadores fuera de servicio'],
    [pendingResult, 'No se pudieron consultar las solicitudes pendientes'],
    [activeResult, 'No se pudieron consultar los servicios activos'],
    [completedResult, 'No se pudieron consultar los servicios completados'],
    [membershipsResult, 'No se pudieron consultar las membresías'],
    [incomeResult, 'No se pudieron consultar los ingresos'],
    [recentResult, 'No se pudieron consultar las solicitudes recientes'],
  ]
  for (const [result, message] of results) {
    if (result.error) throw new Error(`${message}: ${result.error.message}`)
  }

  const names = await getAdminRequestLookups([
    ...new Set(recentResult.data.map((request) => request.customer_id)),
  ])
  const operators = new Map(
    names.operators.map((operator) => [operator.id, operator.full_name]),
  )
  const profiles = new Map(
    names.profiles.map((profile) => [profile.id, profile.full_name]),
  )

  return {
    metrics: {
      customers: customersResult.count || 0,
      operatorsAvailable: availableResult.count || 0,
      operatorsBusy: busyResult.count || 0,
      operatorsOffline: Math.max(
        (operatorsTotalResult.count || 0) -
          (availableResult.count || 0) -
          (busyResult.count || 0) -
          (outOfServiceResult.count || 0),
        0,
      ),
      operatorsOutOfService: outOfServiceResult.count || 0,
      requestsPending: pendingResult.count || 0,
      servicesActive: activeResult.count || 0,
      servicesCompleted: completedResult.count || 0,
      membershipsActive: membershipsResult.count || 0,
      income:
        incomeResult.data === null ? null : Number(incomeResult.data),
    },
    recentRequests: recentResult.data.map((request) => ({
      ...request,
      customerName: profiles.get(request.customer_id) || 'Cliente',
      operatorName: operators.get(request.assigned_operator_id) || 'Sin asignar',
    })),
  }
}

export async function getAdminReportsData(days) {
  if (!Number.isInteger(days) || days < 1 || days > 366) {
    throw new Error('El período del reporte debe estar entre 1 y 366 días.')
  }

  const client = getClient()
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
  const statuses = [
    'received',
    'pending_assignment',
    'operator_assigned',
    'accepted',
    'picked_up',
    'delivered',
    'finalized',
    'operator_en_route',
    'operator_on_site',
    'completed',
    'cancelled',
  ]
  const [statusResults, paymentsCount, incomeResult, customersCount] =
    await Promise.all([
      Promise.all(
        statuses.map((status) =>
          client
            .from('service_requests')
            .select('id', { count: 'exact', head: true })
            .eq('status', status)
            .gte('created_at', since),
        ),
      ),
      client
        .from('payments')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', since),
      client.rpc('get_admin_income_since', { p_since: since }),
      client
        .from('customers')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', since),
    ])

  for (const [index, result] of statusResults.entries()) {
    if (result.error) {
      throw new Error(
        `No se pudo consultar el estado ${statuses[index]}: ${result.error.message}`,
      )
    }
  }
  if (paymentsCount.error) {
    throw new Error(
      `No se pudieron consultar los pagos: ${paymentsCount.error.message}`,
    )
  }
  if (incomeResult.error) {
    throw new Error(
      `No se pudieron consultar los ingresos: ${incomeResult.error.message}`,
    )
  }
  if (customersCount.error) {
    throw new Error(
      `No se pudieron consultar los clientes: ${customersCount.error.message}`,
    )
  }

  return {
    requests: statuses.map((status, index) => ({
      status,
      count: statusResults[index].count || 0,
    })),
    payments: paymentsCount.count || 0,
    income: incomeResult.data === null ? null : Number(incomeResult.data),
    newCustomers: customersCount.count || 0,
  }
}

export async function getAdminUsers() {
  const client = getClient()
  const { data, error } = await client
    .from('admin_users')
    .select('id, role, is_active, created_at, profiles(full_name)')
    .order('created_at', { ascending: false })
  throwQueryError(error, 'No se pudieron cargar los usuarios administrativos')
  return data
}

export async function manageAdminUser({ userId, role, isActive }) {
  const client = getClient()
  const { data, error } = await client.rpc('manage_admin_user', {
    p_user_id: userId,
    p_role: role,
    p_is_active: isActive,
  })
  throwQueryError(error, 'No se pudo actualizar el usuario administrativo')
  return data
}
