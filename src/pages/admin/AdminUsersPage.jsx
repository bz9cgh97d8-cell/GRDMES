import { useCallback, useEffect, useState } from 'react'
import useAuth from '../../contexts/useAuth.js'
import {
  getAdminUsers,
  manageAdminUser,
} from '../../services/serviceRequestService.js'

const roles = [
  ['owner', 'Propietario'],
  ['admin', 'Administrador'],
  ['dispatcher', 'Despachador'],
  ['operator_manager', 'Gestor de operadores'],
  ['finance', 'Finanzas'],
  ['viewer', 'Solo lectura'],
]

function AdminUsersPage() {
  const { session } = useAuth()
  const [users, setUsers] = useState([])
  const [userId, setUserId] = useState(session.user.id)
  const [role, setRole] = useState('owner')
  const [isActive, setIsActive] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadUsers = useCallback(() => getAdminUsers(), [])

  const refreshUsers = useCallback(async () => {
    try {
      setUsers(await loadUsers())
      setError('')
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar los usuarios administrativos.',
      )
    } finally {
      setLoading(false)
    }
  }, [loadUsers])

  useEffect(() => {
    let active = true
    loadUsers()
      .then((nextUsers) => {
        if (!active) return
        setUsers(nextUsers)
        setError('')
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'No se pudieron cargar los usuarios administrativos.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [loadUsers])

  function editUser(user) {
    setUserId(user.id)
    setRole(user.role)
    setIsActive(user.is_active)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await manageAdminUser({ userId: userId.trim(), role, isActive })
      setNotice(
        'Rol guardado. El usuario debe cerrar sesión y volver a entrar para recibir los permisos actualizados.',
      )
      await refreshUsers()
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo actualizar el usuario administrativo.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <p className="section-eyebrow">Seguridad</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        Usuarios administrativos
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        Crea las cuentas en Supabase Auth primero y asígnales su UUID. El rol se
        escribe en metadatos seguros de Auth y en la tabla administrativa; no se
        puede cambiar desde el perfil del cliente.
      </p>
      <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        La primera cuenta administrativa solo puede designarse a sí misma como
        propietaria. Solo un propietario activo puede gestionar después a otros
        usuarios. Mantén al menos un propietario.
      </div>
      {error && (
        <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {notice}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]">
        <form className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5" onSubmit={handleSubmit}>
          <h2 className="font-semibold text-slate-950">Asignar rol</h2>
          <label className="block text-sm font-medium text-slate-700">
            UUID de usuario Auth
            <input
              className="auth-input"
              maxLength={36}
              onChange={(event) => setUserId(event.target.value)}
              required
              value={userId}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Rol
            <select className="auth-input" onChange={(event) => setRole(event.target.value)} value={role}>
              {roles.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input checked={isActive} onChange={(event) => setIsActive(event.target.checked)} type="checkbox" />
            Acceso administrativo activo
          </label>
          <button className="min-h-11 w-full rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50" disabled={saving} type="submit">
            {saving ? 'Guardando...' : 'Guardar rol'}
          </button>
        </form>

        <section>
          <h2 className="mb-3 font-semibold text-slate-950">
            Cuentas administrativas
          </h2>
          {loading ? (
            <p className="text-sm text-slate-500">Cargando usuarios...</p>
          ) : users.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
              Aún no se ha designado el propietario inicial. Puedes registrar
              únicamente tu propia cuenta para iniciar la administración segura.
            </p>
          ) : (
            <div className="space-y-3">
              {users.map((user) => (
                <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4" key={user.id}>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {user.profiles?.full_name || 'Cuenta administrativa'}
                    </p>
                    <p className="mt-1 break-all text-xs text-slate-500">{user.id}</p>
                    <p className="mt-1 text-xs text-slate-600">
                      {roles.find(([value]) => value === user.role)?.[1] || user.role}
                      {' · '}
                      {user.is_active ? 'Activo' : 'Inactivo'}
                    </p>
                  </div>
                  <button
                    className="min-h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    onClick={() => editUser(user)}
                    type="button"
                  >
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

export default AdminUsersPage
