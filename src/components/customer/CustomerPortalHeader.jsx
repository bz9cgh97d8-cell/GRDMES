import { Link, NavLink } from 'react-router-dom'
import BrandLogo from '../brand/BrandLogo.jsx'
import CustomerAccountActions from './CustomerAccountActions.jsx'
import Icon from '../ui/Icon.jsx'
import useAuth from '../../contexts/useAuth.js'

const portalLinks = [
  { label: 'Inicio', to: '/', end: true },
  { label: 'Mi cuenta', to: '/dashboard', end: true },
  { label: 'Solicitudes', to: '/dashboard/solicitudes' },
  { label: 'Planes', to: '/planes', end: true },
]

function CustomerPortalHeader() {
  const { session } = useAuth()
  const visiblePortalLinks = session
    ? portalLinks
    : portalLinks.filter((link) => link.to !== '/planes')

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 sm:px-8">
        <div className="flex min-h-[68px] items-center justify-between gap-3">
          <Link
            aria-label="Radhames Car Services, inicio"
            className="inline-flex min-w-0 shrink-0"
            to="/"
          >
            <BrandLogo size="sm" subtitle="Portal de clientes" />
          </Link>

          <nav
            aria-label="Navegación del portal"
            className="hidden items-center gap-1 lg:flex"
          >
            <PortalLinks links={visiblePortalLinks} />
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {session?.user?.app_metadata?.role === 'admin' && (
              <Link
                aria-label="Panel administrativo"
                className="customer-action customer-action--secondary size-10 min-h-10 px-0"
                to="/admin"
              >
                <Icon className="size-4" name="grid" />
                <span className="sr-only">Panel administrativo</span>
              </Link>
            )}
            <CustomerAccountActions compact />
          </div>
        </div>

        <nav
          aria-label="Navegación del portal, móvil"
          className="flex gap-1 overflow-x-auto border-t border-slate-100 py-2 lg:hidden"
        >
          <PortalLinks compact links={visiblePortalLinks} />
        </nav>
      </div>
    </header>
  )
}

function PortalLinks({ compact = false, links }) {
  return links.map(({ end, label, to }) => (
    <NavLink
      className={({ isActive }) =>
        `inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 text-xs font-semibold transition sm:text-sm ${
          isActive
            ? 'border-rose-100 bg-rose-50 text-blue-800 shadow-sm'
            : 'border-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950'
        } ${compact ? 'px-3' : ''}`
      }
      end={end}
      key={to}
      to={to}
    >
      {label}
    </NavLink>
  ))
}

export default CustomerPortalHeader
