import { useCallback, useEffect, useState } from 'react'
import {
  getAdminRatesAndPayments,
  saveServiceRate,
} from '../../services/serviceRequestService.js'

const emptyRate = {
  province: 'Panamá',
  district: '',
  price: '',
  is_active: false,
  effective_from: new Date().toISOString().slice(0, 16),
  effective_until: '',
}

function AdminRatesPage() {
  const [rates, setRates] = useState([])
  const [form, setForm] = useState(emptyRate)
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadRates = useCallback(() => getAdminRatesAndPayments(), [])

  const refreshRates = useCallback(async () => {
    try {
      const data = await loadRates()
      setRates(data.rates)
      setError('')
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar las tarifas.',
      )
    } finally {
      setLoading(false)
    }
  }, [loadRates])

  useEffect(() => {
    let active = true
    loadRates()
      .then((data) => {
        if (!active) return
        setRates(data.rates)
        setError('')
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar las tarifas.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [loadRates])

  function editRate(rate) {
    setEditingId(rate.id)
    setForm({
      province: rate.province || '',
      district: rate.district || '',
      price: String(rate.price),
      is_active: rate.is_active,
      effective_from: new Date(rate.effective_from).toISOString().slice(0, 16),
      effective_until: rate.effective_until
        ? new Date(rate.effective_until).toISOString().slice(0, 16)
        : '',
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveServiceRate({
        ...form,
        id: editingId || undefined,
        price: Number(form.price),
        effective_from: new Date(form.effective_from).toISOString(),
        effective_until: form.effective_until
          ? new Date(form.effective_until).toISOString()
          : null,
      })
      setForm(emptyRate)
      setEditingId('')
      setNotice('La tarifa se guardó.')
      await refreshRates()
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo guardar la tarifa.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <p className="section-eyebrow">Configuración comercial</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Tarifas de grúa
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        Solo los precios que configures y publiques aquí aparecerán a los
        clientes. Crear una tarifa no activa cobros.
      </p>
      {error && <Alert message={error} />}
      {notice && <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
        <form className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5" onSubmit={handleSubmit}>
          <h2 className="font-semibold text-slate-950">
            {editingId ? 'Editar tarifa' : 'Nueva tarifa'}
          </h2>
          <Input label="Provincia (vacío = todas)" name="province" onChange={setForm} value={form.province} />
          <Input label="Distrito (vacío = todos)" name="district" onChange={setForm} value={form.district} />
          <Input label="Precio en PAB" name="price" onChange={setForm} required step="0.01" type="number" value={form.price} />
          <Input label="Vigente desde" name="effective_from" onChange={setForm} required type="datetime-local" value={form.effective_from} />
          <Input label="Vigente hasta (opcional)" name="effective_until" onChange={setForm} type="datetime-local" value={form.effective_until} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input checked={form.is_active} onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))} type="checkbox" />
            Publicar esta tarifa
          </label>
          <button className="min-h-11 w-full rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50" disabled={saving} type="submit">
            {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Crear tarifa'}
          </button>
        </form>

        <section>
          <h2 className="mb-3 font-semibold text-slate-950">Tarifas configuradas</h2>
          {loading ? (
            <p className="text-sm text-slate-500">Cargando tarifas...</p>
          ) : rates.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
              No hay tarifas configuradas. No se aplican precios de ejemplo.
            </p>
          ) : (
            <div className="space-y-3">
              {rates.map((rate) => (
                <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4" key={rate.id}>
                  <div>
                    <p className="font-semibold text-slate-900">
                      {[rate.district, rate.province].filter(Boolean).join(', ') || 'Tarifa general'}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {rate.currency} {Number(rate.price).toFixed(2)} · {rate.is_active ? 'Publicada' : 'Inactiva'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Desde {new Date(rate.effective_from).toLocaleString('es-PA')}
                    </p>
                  </div>
                  <button className="min-h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50" onClick={() => editRate(rate)} type="button">
                    Editar
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function Input({ label, name, onChange, required = false, step, type = 'text', value }) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input
        className="auth-input"
        max={type === 'number' ? 1000000 : undefined}
        min={type === 'number' ? 0 : undefined}
        name={name}
        onChange={(event) => onChange((current) => ({ ...current, [name]: event.target.value }))}
        required={required}
        step={step}
        type={type}
        value={value}
      />
    </label>
  )
}

function Alert({ message }) {
  return <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{message}</p>
}

export default AdminRatesPage
