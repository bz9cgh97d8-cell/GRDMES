import { useCallback, useEffect, useState } from 'react'
import Icon from '../../components/ui/Icon.jsx'
import {
  getAdminMembershipData,
  saveMembershipPlan,
} from '../../services/serviceRequestService.js'

const emptyPlan = {
  name: '',
  price: '',
  duration_days: '',
  included_tows: '',
  conditions: '',
  is_active: false,
}

function AdminMembershipsPage() {
  const [data, setData] = useState({ memberships: [], plans: [], profiles: [] })
  const [form, setForm] = useState(emptyPlan)
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadData = useCallback(() => getAdminMembershipData(), [])

  const refreshData = useCallback(async () => {
    try {
      setData(await loadData())
      setError('')
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar las membresías.',
      )
    } finally {
      setLoading(false)
    }
  }, [loadData])

  useEffect(() => {
    let active = true
    loadData()
      .then((nextData) => {
        if (!active) return
        setData(nextData)
        setError('')
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las membresías.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [loadData])

  function editPlan(plan) {
    setEditingId(plan.id)
    setForm({
      name: plan.name,
      price: String(plan.price),
      duration_days: String(plan.duration_days),
      included_tows: String(plan.included_tows),
      conditions: plan.conditions || '',
      is_active: plan.is_active,
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveMembershipPlan({
        ...form,
        id: editingId || undefined,
        price: Number(form.price),
        duration_days: Number(form.duration_days),
        included_tows: Number(form.included_tows),
      })
      setForm(emptyPlan)
      setEditingId('')
      setNotice('El plan se guardó. No se creó ningún pago ni membresía.')
      await refreshData()
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo guardar el plan.',
      )
    } finally {
      setSaving(false)
    }
  }

  const profileById = new Map(
    data.profiles.map((profile) => [profile.id, profile]),
  )

  return (
    <div>
      <p className="section-eyebrow">Beneficios</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Membresías
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        Configura planes y consulta las membresías registradas. Activar una
        compra requiere verificar el pago por un canal confirmado.
      </p>
      {error && <Alert message={error} />}
      {notice && <Notice message={notice} />}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]">
        <form
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
          onSubmit={handleSubmit}
        >
          <h2 className="font-semibold text-slate-950">
            {editingId ? 'Editar plan' : 'Crear plan'}
          </h2>
          <Input label="Nombre" name="name" onChange={setForm} required value={form.name} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Precio (PAB)" name="price" onChange={setForm} required step="0.01" type="number" value={form.price} />
            <Input label="Duración (días)" name="duration_days" onChange={setForm} required step="1" type="number" value={form.duration_days} />
          </div>
          <Input label="Grúas incluidas" name="included_tows" onChange={setForm} required step="1" type="number" value={form.included_tows} />
          <label className="block text-sm font-medium text-slate-700">
            Condiciones
            <textarea
              className="auth-input min-h-24"
              maxLength={3000}
              name="conditions"
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  conditions: event.target.value,
                }))
              }
              value={form.conditions}
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              checked={form.is_active}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  is_active: event.target.checked,
                }))
              }
              type="checkbox"
            />
            Publicar plan
          </label>
          <p className="text-xs leading-5 text-amber-800">
            Publicar muestra el precio a clientes, pero no activa ventas ni
            pagos en línea.
          </p>
          <button
            className="min-h-11 w-full rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
            disabled={saving}
            type="submit"
          >
            {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Crear plan'}
          </button>
        </form>

        <section className="space-y-6">
          <div>
            <h2 className="mb-3 font-semibold text-slate-950">Planes</h2>
            {loading ? (
              <p className="text-sm text-slate-500">Cargando planes...</p>
            ) : data.plans.length === 0 ? (
              <Empty message="Todavía no hay planes configurados. No se aplican precios de ejemplo." />
            ) : (
              <div className="space-y-3">
                {data.plans.map((plan) => (
                  <article
                    className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4"
                    key={plan.id}
                  >
                    <div>
                      <h3 className="font-semibold text-slate-900">{plan.name}</h3>
                      <p className="mt-1 text-sm text-slate-600">
                        PAB {Number(plan.price).toFixed(2)} · {plan.duration_days} días · {plan.included_tows} grúas
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {plan.is_active ? 'Publicado' : 'Inactivo'}
                      </p>
                    </div>
                    <button
                      className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      onClick={() => editPlan(plan)}
                      type="button"
                    >
                      <Icon className="size-4" name="settings" />
                      Editar
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>

          <div>
            <h2 className="mb-3 font-semibold text-slate-950">
              Membresías registradas
            </h2>
            {loading ? (
              <p className="text-sm text-slate-500">Cargando membresías...</p>
            ) : data.memberships.length === 0 ? (
              <Empty message="No hay membresías registradas. La compra de planes no está habilitada." />
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {data.memberships.map((membership) => (
                  <div
                    className="grid gap-1 border-b border-slate-100 p-4 text-sm last:border-0 sm:grid-cols-2"
                    key={membership.id}
                  >
                    <span className="font-medium text-slate-800">
                      {profileById.get(membership.customer_id)?.full_name ||
                        membership.customer_id}
                    </span>
                    <span className="text-slate-600">
                      {membership.membership_plans?.name} · {membership.status}
                    </span>
                    <span className="text-xs text-slate-500">
                      {membership.assists_available}/{membership.assists_included}{' '}
                      asistencias disponibles
                    </span>
                    <span className="text-xs text-slate-500">
                      Vence {new Date(membership.expires_at).toLocaleDateString('es-PA')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function Input({
  label,
  name,
  onChange,
  required = false,
  step,
  type = 'text',
  value,
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input
        className="auth-input"
        max={type === 'number' ? 1000000 : undefined}
        min={type === 'number' ? 0 : undefined}
        name={name}
        onChange={(event) =>
          onChange((current) => ({ ...current, [name]: event.target.value }))
        }
        required={required}
        step={step}
        type={type}
        value={value}
      />
    </label>
  )
}

function Alert({ message }) {
  return (
    <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
      {message}
    </p>
  )
}

function Notice({ message }) {
  return (
    <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      {message}
    </p>
  )
}

function Empty({ message }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
      {message}
    </p>
  )
}

export default AdminMembershipsPage
