import { lazy, Suspense } from 'react'
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import AuthProvider from './contexts/AuthProvider.jsx'
import useAuth from './contexts/useAuth.js'
import CustomerHomePage from './pages/customer/CustomerHomePage.jsx'

const CustomerAuthPage = lazy(
  () => import('./pages/customer/CustomerAuthPage.jsx'),
)
const CustomerDashboardPage = lazy(
  () => import('./pages/customer/CustomerDashboardPage.jsx'),
)
const TowRequestPage = lazy(
  () => import('./pages/customer/TowRequestPage.jsx'),
)
const CustomerRequestsPage = lazy(
  () => import('./pages/customer/CustomerRequestsPage.jsx'),
)
const CustomerRequestStatusPage = lazy(
  () => import('./pages/customer/CustomerRequestStatusPage.jsx'),
)
const PlansPage = lazy(() => import('./pages/customer/PlansPage.jsx'))
const AdminAccessDeniedPage = lazy(
  () => import('./pages/admin/AdminAccessDeniedPage.jsx'),
)
const AdminDashboardPage = lazy(
  () => import('./pages/admin/AdminDashboardPage.jsx'),
)
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout.jsx'))
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage.jsx'))
const AdminMapPage = lazy(() => import('./pages/admin/AdminMapPage.jsx'))
const AdminModulePage = lazy(
  () => import('./pages/admin/AdminModulePage.jsx'),
)
const AdminRequestsPage = lazy(
  () => import('./pages/admin/AdminRequestsPage.jsx'),
)
const AdminOperatorsPage = lazy(
  () => import('./pages/admin/AdminOperatorsPage.jsx'),
)
const AdminCustomersPage = lazy(
  () => import('./pages/admin/AdminCustomersPage.jsx'),
)
const AdminMembershipsPage = lazy(
  () => import('./pages/admin/AdminMembershipsPage.jsx'),
)
const AdminRatesPage = lazy(() => import('./pages/admin/AdminRatesPage.jsx'))
const AdminCoveragePage = lazy(
  () => import('./pages/admin/AdminCoveragePage.jsx'),
)
const AdminPaymentsPage = lazy(
  () => import('./pages/admin/AdminPaymentsPage.jsx'),
)
const AdminReportsPage = lazy(
  () => import('./pages/admin/AdminReportsPage.jsx'),
)
const AdminUsersPage = lazy(
  () => import('./pages/admin/AdminUsersPage.jsx'),
)
const OperatorPortalPage = lazy(
  () => import('./pages/operator/OperatorPortalPage.jsx'),
)

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<CustomerHomePage />} />
          <Route
            path="/planes"
            element={<ProtectedCustomerPage Page={PlansPage} />}
          />
          <Route element={<CustomerAuthRoutes />}>
            <Route path="/acceso" element={<></>} />
            <Route path="/registro" element={<></>} />
          </Route>
          <Route
            path="/dashboard"
            element={<ProtectedCustomerDashboard />}
          />
          <Route
            path="/dashboard/solicitar"
            element={<ProtectedCustomerPage Page={TowRequestPage} />}
          />
          <Route
            path="/dashboard/solicitudes"
            element={<ProtectedCustomerPage Page={CustomerRequestsPage} />}
          />
          <Route
            path="/dashboard/solicitudes/:requestId"
            element={<ProtectedCustomerPage Page={CustomerRequestStatusPage} />}
          />
          <Route path="/operador" element={<ProtectedOperatorPortal />} />
          <Route
            path="/admin/acceso"
            element={
              <Suspense fallback={<RouteLoadingPage />}>
                <AdminLoginPage />
              </Suspense>
            }
          />
          <Route path="/admin" element={<RequireAdmin />}>
            <Route
              element={
                <Suspense fallback={<RouteLoadingPage />}>
                  <AdminLayout />
                </Suspense>
              }
            >
              <Route
                index
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminDashboardPage />
                  </Suspense>
                }
              />
              <Route
                path="mapa"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminMapPage />
                  </Suspense>
                }
              />
              <Route
                path="solicitudes"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminRequestsPage />
                  </Suspense>
                }
              />
              <Route
                path="operadores"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminOperatorsPage />
                  </Suspense>
                }
              />
              <Route
                path="clientes"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminCustomersPage />
                  </Suspense>
                }
              />
              <Route
                path="membresias"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminMembershipsPage />
                  </Suspense>
                }
              />
              <Route
                path="tarifas"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminRatesPage />
                  </Suspense>
                }
              />
              <Route
                path="cobertura"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminCoveragePage />
                  </Suspense>
                }
              />
              <Route
                path="pagos"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminPaymentsPage />
                  </Suspense>
                }
              />
              <Route
                path="reportes"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminReportsPage />
                  </Suspense>
                }
              />
              <Route
                path="usuarios"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminUsersPage />
                  </Suspense>
                }
              />
              <Route
                path="*"
                element={
                  <Suspense fallback={<RouteLoadingPage />}>
                    <AdminModulePage />
                  </Suspense>
                }
              />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

function ProtectedCustomerDashboard() {
  const { authError, loading, session } = useAuth()

  if (loading) {
    return <RouteLoadingPage message="Verificando tu cuenta..." />
  }

  if (authError) {
    return (
      <RouteLoadingPage
        message={`No se pudo verificar tu sesión: ${authError}`}
      />
    )
  }

  if (!session) {
    return <Navigate replace to="/acceso" />
  }

  return (
    <Suspense fallback={<RouteLoadingPage />}>
      <CustomerDashboardPage />
    </Suspense>
  )
}

function ProtectedCustomerPage({ Page }) {
  const { authError, loading, session } = useAuth()
  const location = useLocation()

  if (loading) {
    return <RouteLoadingPage message="Verificando tu cuenta..." />
  }
  if (authError) {
    return (
      <RouteLoadingPage
        message={`No se pudo verificar tu sesión: ${authError}`}
      />
    )
  }
  if (!session) {
    return (
      <Navigate
        replace
        state={
          location.pathname === '/dashboard/solicitar'
            ? { returnTo: location.pathname }
            : undefined
        }
        to="/acceso"
      />
    )
  }

  return (
    <Suspense fallback={<RouteLoadingPage />}>
      <Page />
    </Suspense>
  )
}

function ProtectedOperatorPortal() {
  const { authError, loading, session } = useAuth()

  if (loading) {
    return <RouteLoadingPage message="Verificando tu cuenta..." />
  }
  if (authError) {
    return (
      <RouteLoadingPage
        message={`No se pudo verificar tu sesión: ${authError}`}
      />
    )
  }
  if (!session) {
    return <Navigate replace to="/acceso" />
  }

  return (
    <Suspense fallback={<RouteLoadingPage />}>
      <OperatorPortalPage />
    </Suspense>
  )
}

function RequireAdmin() {
  const { authError, loading, session } = useAuth()

  if (loading) {
    return <RouteLoadingPage message="Verificando permisos administrativos..." />
  }

  if (authError) {
    return (
      <RouteLoadingPage
        message={`No se pudo verificar tu sesión: ${authError}`}
      />
    )
  }

  if (!session) {
    return <Navigate replace to="/admin/acceso" />
  }

  if (session.user.app_metadata?.role !== 'admin') {
    return (
      <Suspense fallback={<RouteLoadingPage />}>
        <AdminAccessDeniedPage />
      </Suspense>
    )
  }

  return <Outlet />
}

function CustomerAuthRoutes() {
  const { pathname } = useLocation()
  const mode = pathname === '/registro' ? 'register' : 'login'

  return (
    <Suspense fallback={<RouteLoadingPage />}>
      <CustomerAuthPage mode={mode} />
    </Suspense>
  )
}

function RouteLoadingPage({ message = 'Cargando...' }) {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
      <p aria-live="polite" className="text-sm font-medium text-slate-600">
        {message}
      </p>
    </main>
  )
}

export default App
