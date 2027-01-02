import { useState } from 'react'
import {
  Link,
  NavLink,
  Outlet,
  useNavigate,
} from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import Icon from '../../components/ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'
import { signOutCustomer } from '../../services/authService.js'
import adminNavigation from './adminNavigation.js'

function AdminLayout() {
  const { session } = useAuth()
  const role = session.user.app_metadata?.admin_role || 'owner'
  const navigationByRole = {
    owner: adminNavigation,
    admin: adminNavigation.filter(
      (item) => item.path !== '/admin/usuarios',
    ),
    dispatcher: adminNavigation.filter((item) =>
      ['/admin/mapa', '/admin/solicitudes', '/admin/clientes'].includes(
        item.path,
      ),
    ),
    operator_manager: adminNavigation.filter((item) =>
      [
        '/admin/mapa',
        '/admin/solicitudes',
        '/admin/operadores',
        '/admin/clientes',
      ].includes(item.path),
    ),
    finance: adminNavigation.filter((item) =>
      [
        '/admin/clientes',
        '/admin/membresias',
        '/admin/pagos',
        '/admin/tarifas',
        '/admin/reportes',
      ].includes(item.path),
    ),
    viewer: adminNavigation.filter((item) =>
      ['/admin/mapa', '/admin/solicitudes', '/admin/clientes'].includes(
        item.path,
      ),
    ),
  }
  const visibleNavigation = navigationByRole[role] || []
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSignOutError('')
    setSigningOut(true)
    try {
      await signOutCustomer()
      navigate('/admin/acceso', { replace: true })
    } catch (error) {
      setSignOutError(
        error instanceof Error
          ? error.message
          : 'No se pudo cerrar la sesión. Inténtalo nuevamente.',
      )
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="admin-shell min-h-screen lg:flex">
      {menuOpen && (
        <button
          aria-label="Cerrar menú administrativo"
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden"
          onClick={() => setMenuOpen(false)}
          type="button"
        />
      )}

      <aside
        className={`admin-sidebar ${menuOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden'} w-[min(84vw,280px)] shrink-0 flex-col border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[212px]`}
      >
        <div className="admin-sidebar-brand flex h-[100px] items-center justify-between border-b border-slate-100 px-4">
          <Link className="inline-flex min-w-0" to="/admin">
            <BrandLogo className="admin-brand" size="sm" subtitle="Panel administrativo" />
          </Link>
          <button
            aria-label="Cerrar menú"
            className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setMenuOpen(false)}
            type="button"
          >
            <Icon name="close" />
          </button>
        </div>

        <nav aria-label="Navegación administrativa" className="admin-sidebar-nav flex-1 overflow-y-auto px-3 py-5">
          <p className="admin-sidebar-section-label px-3 pb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
            Gestión
          </p>
          <NavLink
            className={({ isActive }) =>
              `admin-nav-link ${isActive ? 'admin-nav-link-active' : ''}`
            }
            end
            onClick={() => setMenuOpen(false)}
            to="/admin"
          >
            <Icon name="grid" />
            Dashboard
          </NavLink>
          {visibleNavigation.map((item) => (
            <NavLink
              className={({ isActive }) =>
                `admin-nav-link ${isActive ? 'admin-nav-link-active' : ''}`
              }
              key={item.path}
              onClick={() => setMenuOpen(false)}
              to={item.path}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="admin-sidebar-footer border-t border-slate-100 p-4">
          <div className="admin-sidebar-session">
            <span className="admin-session-avatar">
              <Icon name="user" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium">Sesión administrativa</p>
              <p className="mt-1 truncate text-xs font-semibold">
                {session.user.email}
              </p>
            </div>
          </div>
          <button
            className="admin-signout-button"
            disabled={signingOut}
            onClick={handleSignOut}
            type="button"
          >
            <Icon name="log-out" />
            {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex h-[72px] items-center gap-4 border-b border-slate-200 bg-white px-5 lg:hidden">
          <button
            aria-label="Abrir menú administrativo"
            className="grid size-10 place-items-center rounded-lg border border-slate-200 text-slate-700"
            onClick={() => setMenuOpen(true)}
            type="button"
          >
            <Icon name="menu" />
          </button>
          <span className="text-sm font-semibold text-slate-900">
            Panel administrativo
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-5 py-7 sm:px-8 sm:py-9">
          {signOutError && (
            <p
              aria-live="polite"
              className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              role="alert"
            >
              {signOutError}
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export default AdminLayout
