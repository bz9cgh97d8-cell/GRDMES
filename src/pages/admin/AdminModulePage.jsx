import { Navigate, useLocation } from 'react-router-dom'
import Icon from '../../components/ui/Icon.jsx'
import adminNavigation from './adminNavigation.js'

function AdminModulePage() {
  const { pathname } = useLocation()
  const module = adminNavigation.find((item) => item.path === pathname)

  if (!module) {
    return <Navigate replace to="/admin" />
  }

  return (
    <section className="max-w-3xl">
      <p className="section-eyebrow">Administración</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        {module.title}
      </h1>
      <div className="mt-7 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
        <span className="grid size-12 place-items-center rounded-xl bg-blue-50 text-blue-800">
          <Icon name={module.icon} />
        </span>
        <p className="mt-5 text-base font-semibold text-slate-950">
          Módulo pendiente de integración
        </p>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {module.description}
        </p>
      </div>
    </section>
  )
}

export default AdminModulePage
