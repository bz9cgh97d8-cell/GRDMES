import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CustomerPortalHeader from '../../components/customer/CustomerPortalHeader.jsx'
import Icon from '../../components/ui/Icon.jsx'
import MapLibreMap from '../../components/maps/MapLibreMap.jsx'
import useAuth from '../../contexts/useAuth.js'
import openFreeMapProvider from '../../services/maps/openFreeMapProvider.js'
import {
  reverseGeocode,
  searchLocations,
} from '../../services/maps/reverseGeocode.js'
import {
  createTowRequest,
  getCustomerMemberships,
  getNearbyOperatorEstimates,
} from '../../services/serviceRequestService.js'

const initialCenter = [-79.5199, 8.9824]
const stepLabels = [
  'Vehículo y zona',
  'Ubicación',
  'Operadores cercanos',
  'Confirmación',
]

function TowRequestPage() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const customerId = session.user.id
  const [step, setStep] = useState(1)
  const [memberships, setMemberships] = useState([])
  const [membershipError, setMembershipError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [locationMessage, setLocationMessage] = useState('')
  const [pickupAddressStatus, setPickupAddressStatus] = useState('')
  const [destinationAddressStatus, setDestinationAddressStatus] = useState('')
  const [locating, setLocating] = useState(false)
  const [operatorSearch, setOperatorSearch] = useState({
    status: 'idle',
    estimates: [],
    availableOperatorsCount: 0,
    trafficAvailable: false,
    error: '',
  })
  const [destinationSearch, setDestinationSearch] = useState({
    query: '',
    status: 'idle',
    results: [],
    error: '',
  })
  const pickupGeocodeRequest = useRef(0)
  const destinationGeocodeRequest = useRef(0)
  const [pickupLocation, setPickupLocation] = useState(null)
  const [destinationLocation, setDestinationLocation] = useState(null)
  const [selectingDestination, setSelectingDestination] = useState(false)
  const [form, setForm] = useState({
    customerPhone: '',
    destinationAddress: '',
    membershipId: '',
    notes: '',
    pickupAddress: '',
    pickupDistrict: 'Panamá',
    pickupProvince: 'Panamá',
    vehicleMake: '',
    vehicleModel: '',
    vehiclePlate: '',
  })

  const loadMemberships = useCallback(
    () => getCustomerMemberships(customerId),
    [customerId],
  )

  useEffect(() => {
    let active = true
    loadMemberships()
      .then((nextMemberships) => {
        if (!active) return
        setMemberships(nextMemberships)
        setMembershipError('')
      })
      .catch((error) => {
        if (active) {
          setMembershipError(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar tus membresías.',
          )
        }
      })

    return () => {
      active = false
    }
  }, [loadMemberships])

  const resolveAddress = useCallback(
    (latitude, longitude, fieldName, requestRef, setStatus) => {
      const requestId = ++requestRef.current
      setStatus('Buscando referencia de ubicación...')

      reverseGeocode(latitude, longitude)
        .then((address) => {
          if (requestRef.current !== requestId) return
          if (!address) {
            setStatus(
              'No se encontró un nombre para este punto; puedes escribir una referencia.',
            )
            return
          }
          setForm((current) => ({ ...current, [fieldName]: address }))
          setStatus('Referencia completada automáticamente.')
        })
        .catch(() => {
          if (requestRef.current === requestId) {
            setStatus(
              'No se pudo identificar la ubicación; puedes escribir una referencia.',
            )
          }
        })
    },
    [],
  )

  const setDestinationPoint = useCallback((coordinates, address = '') => {
    setDestinationLocation(coordinates)
    setForm((current) => ({ ...current, destinationAddress: address }))
    setSelectingDestination(false)
    setLocationMessage(
      address ? 'Destino encontrado y fijado.' : 'Destino fijado en el mapa.',
    )
    if (address) {
      destinationGeocodeRequest.current += 1
      setDestinationAddressStatus('Referencia completada desde el lugar buscado.')
    } else {
      resolveAddress(
        coordinates[1],
        coordinates[0],
        'destinationAddress',
        destinationGeocodeRequest,
        setDestinationAddressStatus,
      )
    }
  }, [resolveAddress])

  const handleDestinationLocationSelect = useCallback((coordinates) => {
    if (!selectingDestination || !pickupLocation) return
    setDestinationPoint(coordinates)
  }, [pickupLocation, selectingDestination, setDestinationPoint])

  const handleMarkerDragEnd = useCallback((markerId, coordinates) => {
    if (markerId !== 'destination-location') return
    setDestinationPoint(coordinates)
  }, [setDestinationPoint])

  function updateForm(event) {
    const { name, value } = event.target
    if (name === 'pickupAddress') {
      pickupGeocodeRequest.current += 1
      setPickupAddressStatus('')
    } else if (name === 'destinationAddress') {
      destinationGeocodeRequest.current += 1
      setDestinationAddressStatus('')
    }
    setForm((current) => ({ ...current, [name]: value }))
  }

  function updateProvince(event) {
    const pickupProvince = event.target.value
    setForm((current) => ({
      ...current,
      pickupProvince,
      pickupDistrict: pickupProvince === 'Panamá' ? 'Panamá' : 'Arraiján',
    }))
  }

  function updateDestinationSearch(event) {
    setDestinationSearch({
      query: event.target.value,
      status: 'idle',
      results: [],
      error: '',
    })
  }

  async function searchDestination(event) {
    event.preventDefault()
    setDestinationSearch((current) => ({
      ...current,
      status: 'loading',
      results: [],
      error: '',
    }))
    try {
      const results = await searchLocations(destinationSearch.query)
      setDestinationSearch((current) => ({
        ...current,
        status: 'complete',
        results,
        error: '',
      }))
    } catch (error) {
      setDestinationSearch((current) => ({
        ...current,
        status: 'error',
        results: [],
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo buscar este destino.',
      }))
    }
  }

  function selectDestinationResult(result) {
    setDestinationPoint(result.coordinates, result.label)
    setDestinationSearch((current) => ({
      ...current,
      status: 'idle',
      results: [],
    }))
  }

  async function loadNearbyOperators() {
    if (!pickupLocation) return
    setOperatorSearch({
      status: 'loading',
      estimates: [],
      availableOperatorsCount: 0,
      trafficAvailable: false,
      error: '',
    })

    try {
      const result = await getNearbyOperatorEstimates(pickupLocation)
      setOperatorSearch({
        ...result,
        error: '',
      })
    } catch (error) {
      setOperatorSearch({
        status: 'error',
        estimates: [],
        availableOperatorsCount: 0,
        trafficAvailable: false,
        error:
          error instanceof Error
            ? error.message
            : 'No se pudieron consultar los operadores cercanos.',
      })
    }
  }

  function continueToNextStep() {
    setSubmitError('')
    if (step === 1 && !form.customerPhone.trim()) {
      setSubmitError('Ingresa un teléfono de contacto para continuar.')
      return
    }
    if (step === 2 && !pickupLocation) {
      setSubmitError('Confirma el punto de recogida con el botón Usar mi GPS.')
      return
    }
    if (step === 2 && !destinationLocation) {
      setSubmitError('Selecciona el punto de destino en el mapa.')
      return
    }
    if (step === 2) {
      setStep(3)
      void loadNearbyOperators()
      return
    }
    setStep((current) => Math.min(current + 1, stepLabels.length))
  }

  function goToPreviousStep() {
    setSubmitError('')
    setStep((current) => Math.max(current - 1, 1))
  }

  function shareGpsLocation() {
    setLocationMessage('')
    if (!navigator.geolocation) {
      setLocationMessage('Este navegador no ofrece geolocalización.')
      return
    }

    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPickupLocation([coords.longitude, coords.latitude])
        setDestinationLocation(null)
        destinationGeocodeRequest.current += 1
        setDestinationAddressStatus('')
        setForm((current) => ({
          ...current,
          pickupAddress: '',
          destinationAddress: '',
        }))
        setSelectingDestination(true)
        setLocationMessage('Recogida fijada con GPS.')
        resolveAddress(
          coords.latitude,
          coords.longitude,
          'pickupAddress',
          pickupGeocodeRequest,
          setPickupAddressStatus,
        )
        setLocating(false)
      },
      (error) => {
        setLocationMessage(
          error.code === error.PERMISSION_DENIED
            ? 'No se concedió permiso para compartir tu ubicación.'
            : 'No se pudo obtener tu ubicación GPS. Vuelve a intentarlo o revisa los permisos del dispositivo.',
        )
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!form.customerPhone.trim()) {
      setSubmitError('Ingresa un teléfono de contacto.')
      setStep(1)
      return
    }
    if (!pickupLocation) {
      setSubmitError('Confirma el punto de recogida con el botón Usar mi GPS.')
      return
    }
    if (!destinationLocation) {
      setSubmitError('Selecciona el punto de destino en el mapa.')
      return
    }
    setSubmitting(true)
    setSubmitError('')

    try {
      const request = await createTowRequest({
        ...form,
        customerId,
        membershipId: form.membershipId || null,
        pickupDistrict: form.pickupDistrict,
        pickupProvince: form.pickupProvince,
        pickupLocation,
        destinationLocation,
      })
      navigate(`/dashboard/solicitudes/${request.id}`)
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'No se pudo enviar la solicitud. Inténtalo nuevamente.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const mapCenter = destinationLocation || pickupLocation || initialCenter
  const mapZoom = destinationLocation ? 14 : pickupLocation ? 15 : 11
  const locationMarkers = useMemo(
    () => [
      ...(pickupLocation
        ? [
            {
              id: 'pickup-location',
              label: form.pickupAddress || 'Ubicación actual (GPS)',
              coordinates: pickupLocation,
              color: '#981b2b',
            },
          ]
        : []),
      ...(destinationLocation
        ? [
            {
              id: 'destination-location',
              label: form.destinationAddress || 'Destino (arrastra para ajustar)',
              coordinates: destinationLocation,
              color: '#2f2f33',
              draggable: true,
            },
          ]
        : []),
    ],
    [
      destinationLocation,
      form.destinationAddress,
      form.pickupAddress,
      pickupLocation,
    ],
  )
  const mapFitCoordinates = useMemo(
    () =>
      pickupLocation && destinationLocation
        ? [pickupLocation, destinationLocation]
        : [],
    [destinationLocation, pickupLocation],
  )
  return (
    <div className="min-h-screen bg-slate-50">
      <CustomerPortalHeader />

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        <div>
          <p className="section-eyebrow">Asistencia vial</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            Solicitar grúa
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Completa estos pasos para enviar tu solicitud.
          </p>
        </div>

        <div className="mt-6 max-w-3xl">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-semibold text-slate-900">
              Paso {step} de {stepLabels.length}
            </span>
            <span className="truncate text-slate-600">
              {stepLabels[step - 1]}
            </span>
          </div>
          <div
            aria-label={`Paso ${step} de ${stepLabels.length}: ${stepLabels[step - 1]}`}
            aria-valuemax={stepLabels.length}
            aria-valuemin={1}
            aria-valuenow={step}
            className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
          >
            <div
              className="h-full rounded-full bg-blue-800 transition-all duration-300"
              style={{ width: `${(step / stepLabels.length) * 100}%` }}
            />
          </div>
        </div>

        <form
          className="mt-5 max-w-3xl space-y-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-7"
          onSubmit={handleSubmit}
        >
          {step === 1 && (
            <section className="space-y-6">
              <div>
                <h2 className="font-semibold text-slate-950">
                  Datos del vehículo
                </h2>
                <div className="mt-2 grid gap-3 sm:grid-cols-2 sm:gap-4">
                  <Field label="Marca (opcional)" name="vehicleMake" onChange={updateForm} value={form.vehicleMake} />
                  <Field label="Modelo (opcional)" name="vehicleModel" onChange={updateForm} value={form.vehicleModel} />
                  <Field label="Placa (opcional)" name="vehiclePlate" onChange={updateForm} value={form.vehiclePlate} />
                  <Field
                    autoComplete="tel"
                    label="Teléfono de contacto"
                    name="customerPhone"
                    onChange={updateForm}
                    required
                    type="tel"
                    value={form.customerPhone}
                  />
                </div>
              </div>

              <div>
                <h2 className="font-semibold text-slate-950">
                  Zona aproximada del servicio
                </h2>
                <div className="mt-2 grid gap-3 sm:grid-cols-2 sm:gap-4">
                  <label className="block text-sm font-medium text-slate-700">
                    Provincia
                    <select
                      className="auth-input"
                      name="pickupProvince"
                      onChange={updateProvince}
                      required
                      value={form.pickupProvince}
                    >
                      <option value="Panamá">Panamá</option>
                      <option value="Panamá Oeste">Panamá Oeste</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Distrito
                    <select
                      className="auth-input"
                      name="pickupDistrict"
                      onChange={updateForm}
                      required
                      value={form.pickupDistrict}
                    >
                      {form.pickupProvince === 'Panamá' ? (
                        <option value="Panamá">Panamá</option>
                      ) : (
                        <>
                          <option value="Arraiján">Arraiján</option>
                          <option value="La Chorrera">La Chorrera</option>
                        </>
                      )}
                    </select>
                  </label>
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-500">
                  Esta zona declarada permite filtrar el despacho; no se deduce
                  automáticamente de tu GPS.
                </p>
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-950">
                    {pickupLocation
                      ? destinationLocation
                        ? 'Puntos del servicio'
                        : 'Punto de destino'
                      : 'Punto de recogida'}
                  </h2>
                  <p className="mt-1 text-xs font-medium text-slate-500">
                    Recogida y destino
                  </p>
                </div>
                {!pickupLocation ? (
                  <button
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-blue-200 px-4 text-sm font-semibold text-blue-800 transition hover:bg-blue-50 disabled:opacity-60"
                    disabled={locating}
                    onClick={shareGpsLocation}
                    type="button"
                  >
                    <Icon className="size-4" name="map-pin" />
                    {locating ? 'Obteniendo GPS...' : 'Usar mi GPS'}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-emerald-50 px-3 text-xs font-semibold text-emerald-800">
                      <Icon className="size-4" name="check" />
                      Recogida fijada
                    </span>
                    <button
                      aria-pressed={selectingDestination}
                      className="min-h-10 rounded-lg border border-blue-200 px-3 text-xs font-semibold text-blue-800 transition hover:bg-blue-50"
                      onClick={() =>
                        setSelectingDestination((current) => !current)
                      }
                      type="button"
                    >
                      {selectingDestination
                        ? 'Cancelar selección'
                        : destinationLocation
                          ? 'Cambiar destino'
                          : 'Elegir destino'}
                    </button>
                    {destinationLocation && (
                      <button
                        aria-label="Borrar destino"
                        className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                        onClick={() => {
                          setDestinationLocation(null)
                          destinationGeocodeRequest.current += 1
                          setDestinationAddressStatus('')
                          setForm((current) => ({
                            ...current,
                            destinationAddress: '',
                          }))
                          setSelectingDestination(true)
                          setLocationMessage('Destino borrado.')
                        }}
                        title="Borrar destino"
                        type="button"
                      >
                        <Icon className="size-4" name="trash" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              {pickupLocation && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <label
                    className="block text-sm font-semibold text-slate-800"
                    htmlFor="destination-search"
                  >
                    Busca el destino por nombre o dirección
                  </label>
                  <form
                    className="mt-2 flex flex-col gap-2 sm:flex-row"
                    onSubmit={searchDestination}
                  >
                    <input
                      autoComplete="street-address"
                      className="auth-input mt-0 min-w-0 flex-1"
                      id="destination-search"
                      maxLength={120}
                      onChange={updateDestinationSearch}
                      placeholder="Ej. Albrook Mall, Panamá"
                      value={destinationSearch.query}
                    />
                    <button
                      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60"
                      disabled={destinationSearch.status === 'loading'}
                      type="submit"
                    >
                      <Icon className="size-4" name="map-pin" />
                      {destinationSearch.status === 'loading'
                        ? 'Buscando...'
                        : 'Buscar destino'}
                    </button>
                  </form>
                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    Elige un resultado para fijarlo. También puedes arrastrar
                    el marcador oscuro en el mapa para ajustar el punto exacto.
                  </p>
                  {destinationSearch.status === 'error' && (
                    <p
                      aria-live="polite"
                      className="mt-2 text-sm text-red-700"
                      role="alert"
                    >
                      {destinationSearch.error}
                    </p>
                  )}
                  {destinationSearch.status === 'complete' &&
                    destinationSearch.results.length === 0 && (
                      <p
                        aria-live="polite"
                        className="mt-2 text-sm text-slate-600"
                        role="status"
                      >
                        No se encontraron lugares. Prueba con otro nombre o
                        dirección.
                      </p>
                    )}
                  {destinationSearch.results.length > 0 && (
                    <ul
                      aria-label="Resultados de búsqueda de destinos"
                      className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white"
                    >
                      {destinationSearch.results.map((result, index) => (
                        <li key={`${result.coordinates.join(',')}-${index}`}>
                          <button
                            className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm text-slate-700 transition hover:bg-blue-50 hover:text-blue-900 focus-visible:bg-blue-50 focus-visible:outline-none"
                            onClick={() => selectDestinationResult(result)}
                            type="button"
                          >
                            <Icon
                              className="size-4 shrink-0 text-blue-800"
                              name="map-pin"
                            />
                            <span>{result.label}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="mt-3 grid gap-3 sm:grid-cols-2 sm:gap-4">
                <Field
                  label="Referencia de recogida (opcional)"
                  hint={pickupAddressStatus}
                  name="pickupAddress"
                  onChange={updateForm}
                  value={form.pickupAddress}
                />
                {pickupLocation && (
                  <Field
                    label="Referencia del destino (opcional)"
                    hint={destinationAddressStatus}
                    name="destinationAddress"
                    onChange={updateForm}
                    value={form.destinationAddress}
                  />
                )}
              </div>
              {locationMessage && (
                <p aria-live="polite" className="mt-2 text-xs text-blue-800">
                  {locationMessage}
                </p>
              )}
              {pickupLocation && !selectingDestination && !destinationLocation && (
                <p className="mt-2 text-xs text-slate-500">
                  Pulsa «Elegir destino» y marca el punto en el mapa.
                </p>
              )}
              {selectingDestination && (
                <p aria-live="polite" className="mt-2 text-sm text-blue-800">
                  Toca el mapa para fijar el destino.
                </p>
              )}
              <div className="mt-3 h-[260px] overflow-hidden rounded-xl border border-slate-200 sm:h-[340px] lg:h-[420px]">
                <MapLibreMap
                  center={mapCenter}
                  fitCoordinates={mapFitCoordinates}
                  markers={locationMarkers}
                  onMarkerDragEnd={handleMarkerDragEnd}
                  onLocationSelect={handleDestinationLocationSelect}
                  provider={openFreeMapProvider}
                  selectionEnabled={Boolean(
                    pickupLocation && selectingDestination,
                  )}
                  zoom={mapZoom}
                />
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="space-y-5">
              <div>
                <p className="section-eyebrow">Despacho automático</p>
                <h2 className="mt-2 text-xl font-semibold text-slate-950">
                  Operadores cercanos
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Al confirmar, el sistema asignará automáticamente la
                  asistencia al operador disponible más cercano y la enviará a
                  su panel.
                </p>
                {operatorSearch.availableOperatorsCount >
                  operatorSearch.estimates.length && (
                  <p className="mt-2 text-xs text-slate-500">
                    Mostrando {operatorSearch.estimates.length} de{' '}
                    {operatorSearch.availableOperatorsCount} operadores
                    disponibles, ordenados por cercanía.
                  </p>
                )}
              </div>

              {operatorSearch.status === 'loading' && (
                <div
                  aria-label="Buscando operadores disponibles"
                  className="space-y-3"
                  role="status"
                >
                  <span className="sr-only">
                    Consultando disponibilidad y rutas...
                  </span>
                  {[1, 2, 3].map((placeholder) => (
                    <div
                      aria-hidden="true"
                      className="animate-pulse rounded-xl border border-slate-200 p-4"
                      key={placeholder}
                    >
                      <div className="h-4 w-40 rounded bg-slate-200" />
                      <div className="mt-3 h-4 w-56 rounded bg-slate-100" />
                    </div>
                  ))}
                </div>
              )}

              {operatorSearch.status === 'empty' && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                  No hay operadores disponibles con GPS reciente en este
                  momento. Puedes enviar la solicitud; quedará pendiente y se
                  asignará cuando haya una unidad disponible.
                </p>
              )}

              {operatorSearch.status === 'error' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm leading-6 text-amber-900">
                    {operatorSearch.error} Al confirmar, el servidor aún
                    intentará asignar al operador más cercano con GPS reciente.
                  </p>
                  <button
                    className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-950 transition hover:bg-amber-100"
                    onClick={() => void loadNearbyOperators()}
                    type="button"
                  >
                    <Icon className="size-4" name="refresh" />
                    Intentar de nuevo
                  </button>
                </div>
              )}

              {operatorSearch.estimates.length > 0 && (
                <div className="space-y-3">
                  {operatorSearch.estimates.map((estimate, index) => (
                    <article
                      className={`rounded-xl border p-4 transition ${
                        index === 0
                          ? 'border-blue-300 bg-blue-50/70 shadow-sm'
                          : 'border-slate-200 bg-white'
                      }`}
                      key={`${estimate.label}-${index}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold text-slate-950">
                          {estimate.label}
                        </h3>
                        {index === 0 && (
                          <span className="rounded-full bg-blue-800 px-2.5 py-1 text-xs font-semibold text-white">
                            Asignación automática
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
                        <span className="inline-flex items-center gap-2">
                          <Icon
                            className="size-4 text-blue-800"
                            name="map-pin"
                          />
                          {estimate.distanceKm} km
                          {estimate.distanceType === 'straight_line'
                            ? ' en línea recta'
                            : ' por carretera'}
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <Icon
                            className="size-4 text-blue-800"
                            name="clock"
                          />
                          {estimate.etaMinutes
                            ? `Llegada aprox. en ${estimate.etaMinutes} min`
                            : 'Tiempo de llegada no disponible'}
                        </span>
                      </div>
                      {estimate.etaMinutes &&
                        estimate.distanceType === 'road' && (
                          <p className="mt-2 text-xs leading-5 text-slate-500">
                            ETA calculada con tráfico actual.
                            {estimate.trafficDelaySeconds > 0 &&
                              ` El tráfico añade aprox. ${Math.ceil(estimate.trafficDelaySeconds / 60)} min.`}
                          </p>
                        )}
                    </article>
                  ))}
                </div>
              )}

              {operatorSearch.estimates.some(
                (estimate) => estimate.distanceType === 'straight_line',
              ) && (
                <p className="text-xs leading-5 text-slate-500">
                  La distancia en línea recta no representa la ruta por
                  carretera. El ETA con tráfico aparecerá cuando el servicio de
                  rutas esté disponible; no se muestran tiempos inventados.
                </p>
              )}
            </section>
          )}

          {step === 4 && (
            <section className="space-y-5">
              <div>
                <h2 className="font-semibold text-slate-950">
                  Revisa tu solicitud
                </h2>
                <dl className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
                  <ReviewItem
                    label="Vehículo"
                    value={
                      [form.vehicleMake, form.vehicleModel]
                        .filter(Boolean)
                        .join(' ') || 'No indicado'
                    }
                  />
                  <ReviewItem
                    label="Teléfono"
                    value={form.customerPhone || 'No indicado'}
                  />
                  <ReviewItem
                    label="Zona"
                    value={`${form.pickupDistrict}, ${form.pickupProvince}`}
                  />
                  <ReviewItem
                    label="Recogida"
                    value={form.pickupAddress || 'Ubicación GPS fijada'}
                  />
                  <ReviewItem
                    label="Destino"
                    value={form.destinationAddress || 'Punto fijado en el mapa'}
                  />
                  <ReviewItem
                    label="Asignación"
                    value={
                      operatorSearch.availableOperatorsCount > 0
                        ? 'Se asignará automáticamente al operador más cercano al confirmar.'
                        : 'Se buscará automáticamente una unidad disponible al confirmar.'
                    }
                  />
                  {form.vehiclePlate && (
                    <ReviewItem label="Placa" value={form.vehiclePlate} />
                  )}
                </dl>
              </div>

              <label className="block text-sm font-medium text-slate-700">
                Usar asistencia de membresía
                <select
                  className="auth-input"
                  name="membershipId"
                  onChange={updateForm}
                  value={form.membershipId}
                >
                  <option value="">Solicitar sin descontar una asistencia</option>
                  {memberships.map((membership) => (
                    <option
                      key={membership.id}
                      disabled={membership.assists_available < 1}
                      value={membership.id}
                    >
                      {membership.membership_plans?.name || 'Membresía'} ·{' '}
                      {membership.assists_available} disponibles
                    </option>
                  ))}
                </select>
                {membershipError && (
                  <span className="mt-1 block text-xs text-amber-800">
                    {membershipError}
                  </span>
                )}
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Observaciones (opcional)
                <textarea
                  className="auth-input min-h-24 resize-y"
                  maxLength={2000}
                  name="notes"
                  onChange={updateForm}
                  value={form.notes}
                />
              </label>
            </section>
          )}

          {submitError && <Alert message={submitError} />}

          <div className="-mx-4 -mb-4 sticky bottom-0 z-10 flex flex-col-reverse gap-3 border-t border-slate-200 bg-white/95 p-4 backdrop-blur sm:static sm:mx-0 sm:mb-0 sm:flex-row sm:justify-between sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            {step > 1 ? (
              <button
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:min-w-32"
                onClick={goToPreviousStep}
                type="button"
              >
                Atrás
              </button>
            ) : (
              <span className="hidden sm:block" />
            )}
            {step < stepLabels.length ? (
              <button
                className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-blue-800 px-5 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60 sm:w-auto sm:min-w-40"
                disabled={
                  step === 3 && operatorSearch.status === 'loading'
                }
                onClick={continueToNextStep}
                type="button"
              >
                {step === 3
                  ? 'Continuar con el más cercano'
                  : 'Continuar'}
                <Icon className="ml-2 size-4" name="arrow-right" />
              </button>
            ) : (
              <button
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 text-sm font-semibold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:bg-slate-300 sm:w-auto sm:min-w-52"
                disabled={submitting}
                type="submit"
              >
                <Icon className="size-5" name="tow" />
                {submitting ? 'Enviando...' : 'Confirmar solicitud'}
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  )
}

function Field({
  autoComplete,
  label,
  hint,
  name,
  onChange,
  required = false,
  type = 'text',
  value,
}) {
  return (
    <label className="mt-4 block text-sm font-medium text-slate-700">
      {label}
      <input
        autoComplete={autoComplete}
        className="auth-input"
        maxLength={type === 'text' ? 120 : undefined}
        name={name}
        onChange={onChange}
        required={required}
        type={type}
        value={value}
      />
      {hint && (
        <span
          aria-live="polite"
          className="mt-1 block text-xs font-normal text-slate-500"
          role="status"
        >
          {hint}
        </span>
      )}
    </label>
  )
}

function ReviewItem({ label, value }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 break-words font-medium text-slate-900">{value}</dd>
    </div>
  )
}

function Alert({ message }) {
  return (
    <p
      aria-live="polite"
      className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
      role="alert"
    >
      {message}
    </p>
  )
}

export default TowRequestPage
