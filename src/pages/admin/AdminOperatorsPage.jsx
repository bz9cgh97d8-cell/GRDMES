import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/ui/Icon.jsx'
import {
  getAdminOperatorAccounts,
  getAdminOperators,
  saveOperator,
  subscribeToAdminOperatorLocations,
} from '../../services/serviceRequestService.js'
import {
  getGpsSignalColor,
  getGpsSignalLabel,
  getNextGpsSignalTransitionAt,
  getOperatorGpsSignal,
} from '../../services/operatorGpsStatus.js'

const emptyOperator = {
  user_id: '',
  full_name: '',
  identification_number: '',
  phone: '',
  email: '',
  province: 'Panamá',
  district: '',
  coverage_area: '',
  availability: 'offline',
  vehicleId: '',
  vehicleMake: '',
  vehicleModel: '',
  vehiclePlate: '',
}

function AdminOperatorsPage() {
  const [operators, setOperators] = useState([])
  const [accounts, setAccounts] = useState([])
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const [form, setForm] = useState(emptyOperator)
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const latestOperatorRefresh = useRef(0)
  const operatorIds = useRef(new Set())

  const loadOperators = useCallback(async () => {
    const [nextOperators, nextAccounts] = await Promise.all([
      getAdminOperators(),
      getAdminOperatorAccounts(),
    ])
    return { operators: nextOperators, accounts: nextAccounts }
  }, [])

  const linkedUserIds = new Set(
    operators
      .filter((operator) => operator.user_id && operator.id !== editingId)
      .map((operator) => operator.user_id),
  )
  const availableAccounts = accounts.filter(
    (account) => !linkedUserIds.has(account.id),
  )
  const selectedAccountIsUnavailable =
    form.user_id &&
    !availableAccounts.some((account) => account.id === form.user_id)

  const refreshOperators = useCallback(async () => {
    try {
      const result = await loadOperators()
      setOperators(result.operators)
      operatorIds.current = new Set(result.operators.map((operator) => operator.id))
      setAccounts(result.accounts)
      setError('')
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar los operadores.',
      )
    } finally {
      setLoading(false)
    }
  }, [loadOperators])

  useEffect(() => {
    let active = true
    const refreshOperators = () => {
      const requestId = ++latestOperatorRefresh.current
      loadOperators()
        .then(({ operators: nextOperators, accounts: nextAccounts }) => {
          if (!active || requestId !== latestOperatorRefresh.current) return
          setOperators(nextOperators)
          operatorIds.current = new Set(
            nextOperators.map((operator) => operator.id),
          )
          setAccounts(nextAccounts)
          setError('')
        })
        .catch((loadError) => {
          if (active && requestId === latestOperatorRefresh.current) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : 'No se pudieron cargar los operadores.',
            )
          }
        })
        .finally(() => {
          if (active && requestId === latestOperatorRefresh.current) {
            setLoading(false)
          }
        })
    }

    const applyOperatorChange = (payload) => {
      const nextOperator = payload?.new
      if (payload?.eventType !== 'UPDATE' || !nextOperator?.id) {
        refreshOperators()
        return
      }
      if (!operatorIds.current.has(nextOperator.id)) {
        refreshOperators()
        return
      }
      latestOperatorRefresh.current += 1
      operatorIds.current.add(nextOperator.id)
      setOperators((current) => {
        return current.map((operator) =>
          operator.id === nextOperator.id
            ? { ...operator, ...nextOperator }
            : operator,
        )
      })
      setCurrentTime(Date.now())
    }

    refreshOperators()
    const channel = subscribeToAdminOperatorLocations(
      applyOperatorChange,
      (status) => {
        if (active && status === 'SUBSCRIBED') refreshOperators()
      },
    )
    const interval = window.setInterval(refreshOperators, 30000)

    return () => {
      active = false
      latestOperatorRefresh.current += 1
      window.clearInterval(interval)
      channel.unsubscribe()
    }
  }, [loadOperators])

  useEffect(() => {
    const nextSignalChangeAt = operators.reduce((soonest, operator) => {
      const nextTransition = getNextGpsSignalTransitionAt(
        operator,
        currentTime,
      )
      if (nextTransition === null) return soonest
      return soonest === null || nextTransition < soonest
        ? nextTransition
        : soonest
    }, null)

    if (nextSignalChangeAt === null) return undefined

    const timer = window.setTimeout(
      () => setCurrentTime(Date.now()),
      Math.max(0, nextSignalChangeAt - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [currentTime, operators])

  function editOperator(operator) {
    const vehicle = operator.operator_vehicles?.[0]
    setEditingId(operator.id)
    setForm({
      user_id: operator.user_id || '',
      full_name: operator.full_name,
      identification_number: operator.identification_number,
      phone: operator.phone,
      email: operator.email || '',
      province: operator.province,
      district: operator.district || '',
      coverage_area: operator.coverage_area || '',
      availability: operator.availability,
      vehicleId: vehicle?.id || '',
      vehicleMake: vehicle?.make || '',
      vehicleModel: vehicle?.model || '',
      vehiclePlate: vehicle?.plate || '',
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveOperator({
        ...form,
        id: editingId || undefined,
        user_id: form.user_id.trim() || null,
        vehicleId: form.vehicleId || null,
      })
      setForm(emptyOperator)
      setEditingId('')
      setNotice('Los datos del operador se guardaron.')
      await refreshOperators()
    } catch (saveError) {
      const message =
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo guardar el operador.'
      if (message.startsWith('El operador se guardó, pero')) {
        await refreshOperators()
      }
      setError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div>
        <p className="section-eyebrow">Despacho</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
          Operadores
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Registra el perfil operativo, vincula una cuenta existente de Auth y
          asigna una grúa para habilitar el acceso a AppOperadores.
        </p>
      </div>

      {error && <Alert message={error} />}
      {notice && (
        <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {notice}
        </p>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
        <form
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
          onSubmit={handleSubmit}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-950">
              {editingId ? 'Editar operador' : 'Registrar operador'}
            </h2>
            {editingId && (
              <button
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                onClick={() => {
                  setEditingId('')
                  setForm(emptyOperator)
                }}
                type="button"
              >
                Cancelar edición
              </button>
            )}
          </div>
          <Input label="Nombre completo" name="full_name" onChange={setForm} required value={form.full_name} />
          <Input label="Documento de identificación" name="identification_number" onChange={setForm} required value={form.identification_number} />
          <Input label="Teléfono" maxLength={30} minLength={7} name="phone" onChange={setForm} required type="tel" value={form.phone} />
          <Input label="Correo de contacto (opcional)" name="email" onChange={setForm} type="email" value={form.email} />
          <label className="block text-sm font-medium text-slate-700">
            Cuenta existente de Supabase Auth
            <select
              className="auth-input"
              disabled={loading || saving}
              name="user_id"
              onChange={(event) => {
                const account = accounts.find(
                  (item) => item.id === event.target.value,
                )
                setForm((current) => ({
                  ...current,
                  user_id: event.target.value,
                  full_name: current.full_name || account?.full_name || '',
                  phone: current.phone || account?.phone || '',
                }))
              }}
              value={form.user_id}
            >
              <option value="">Sin vincular a AppOperadores</option>
              {selectedAccountIsUnavailable && (
                <option value={form.user_id}>
                  Cuenta actualmente vinculada · {form.user_id.slice(0, 8)}
                </option>
              )}
              {availableAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.full_name || 'Cuenta sin nombre'}
                  {account.phone ? ` · ${account.phone}` : ''}
                  {` · ${account.id.slice(0, 8)}`}
                </option>
              ))}
            </select>
          </label>
          <p className="-mt-2 text-xs leading-5 text-slate-500">
            Solo aparecen cuentas existentes. Esta pantalla no crea usuarios
            ni contraseñas; una cuenta ya vinculada a otro operador no se puede
            seleccionar.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Provincia" name="province" onChange={setForm} required value={form.province} />
            <Input label="Distrito" name="district" onChange={setForm} value={form.district} />
          </div>
          <Input label="Cobertura" name="coverage_area" onChange={setForm} value={form.coverage_area} />
          <label className="block text-sm font-medium text-slate-700">
            Disponibilidad administrativa
            <select
              className="auth-input"
              name="availability"
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  availability: event.target.value,
                }))
              }
              value={form.availability}
            >
              <option value="offline">Desconectado</option>
              <option value="available">Disponible (requiere GPS reciente)</option>
              <option value="out_of_service">Fuera de servicio</option>
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Marca de grúa (opcional)" name="vehicleMake" onChange={setForm} value={form.vehicleMake} />
            <Input label="Modelo de grúa (opcional)" name="vehicleModel" onChange={setForm} value={form.vehicleModel} />
          </div>
          <Input label="Placa de grúa" name="vehiclePlate" onChange={setForm} required value={form.vehiclePlate} />
          <p className="-mt-2 text-xs leading-5 text-slate-500">
            Cada placa es única. Una unidad asignada a otro operador no se
            moverá automáticamente.
          </p>
          <button
            className="min-h-11 w-full rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
            disabled={saving}
            type="submit"
          >
            {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Registrar operador'}
          </button>
        </form>

        <section>
          <h2 className="mb-3 font-semibold text-slate-950">
            Operadores registrados
          </h2>
          {loading ? (
            <p className="text-sm text-slate-500">Cargando operadores...</p>
          ) : operators.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
              Aún no hay operadores registrados.
            </p>
          ) : (
            <div className="space-y-3">
              {operators.map((operator) => {
                const gpsSignal = getOperatorGpsSignal(operator, currentTime)
                return (
                  <article
                    className="rounded-2xl border border-slate-200 bg-white p-5"
                    key={operator.id}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-slate-950">
                          {operator.full_name}
                        </h3>
                        <p className="mt-1 text-sm text-slate-600">
                          {operator.phone} · {operator.province}
                          {operator.district ? `, ${operator.district}` : ''}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {operator.operator_vehicles?.map((vehicle) =>
                            [vehicle.make, vehicle.model, vehicle.plate]
                              .filter(Boolean)
                              .join(' · '),
                          ).join(', ') || 'Grúa sin registrar'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {operator.user_id
                            ? `Cuenta AppOperadores: ${
                                accounts.find(
                                  (account) => account.id === operator.user_id,
                                )?.full_name || operator.user_id.slice(0, 8)
                              }`
                            : 'Sin cuenta vinculada a AppOperadores'}
                        </p>
                        <div className="mt-2 space-y-1 text-xs">
                          <p className="flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full"
                              style={{
                                backgroundColor: getGpsSignalColor(gpsSignal),
                              }}
                            />
                            <span
                              style={{ color: getGpsSignalColor(gpsSignal) }}
                            >
                              {getGpsSignalLabel(gpsSignal)}
                            </span>
                          </p>
                          <p className="text-slate-500">
                            Estado operativo: {operator.availability}
                          </p>
                          {gpsSignal !== 'active' && (
                            <p className="text-slate-500">
                              Se conserva la última posición conocida.
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        aria-label={`Editar ${operator.full_name}`}
                        className="grid size-9 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                        onClick={() => editOperator(operator)}
                        type="button"
                      >
                        <Icon name="settings" />
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function Input({
  label,
  maxLength = 120,
  minLength,
  name,
  onChange,
  required = false,
  type = 'text',
  value,
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input
        className="auth-input"
        maxLength={maxLength}
        minLength={minLength}
        name={name}
        onChange={(event) =>
          onChange((current) => ({ ...current, [name]: event.target.value }))
        }
        required={required}
        type={type}
        value={value}
      />
    </label>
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

export default AdminOperatorsPage
