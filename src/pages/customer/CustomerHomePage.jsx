import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import BrandLogo from '../../components/brand/BrandLogo.jsx'
import CustomerAccountActions from '../../components/customer/CustomerAccountActions.jsx'
import Icon from '../../components/ui/Icon.jsx'
import ServiceCard from '../../components/customer/ServiceCard.jsx'
import useAuth from '../../contexts/useAuth.js'

const towingService = {
  icon: 'tow',
  title: 'Servicio de grúa',
  description:
    'Traslado de tu vehículo cuando no puede continuar el recorrido.',
}

const coverageAreas = ['Ciudad de Panamá', 'Arraiján', 'La Chorrera']

function CustomerHomePage() {
  const { loading: authLoading, session } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [activeSection, setActiveSection] = useState(
    () => window.location.hash.slice(1) || 'inicio',
  )

  function closeMenu() {
    setMenuOpen(false)
  }

  function selectSection(section) {
    setActiveSection(section)
    closeMenu()
  }

  useEffect(() => {
    const sectionIds = ['inicio', 'servicios', 'planes', 'contacto']
    let plansPreloaded = false
    const preloadPlans = () => {
      if (plansPreloaded) return
      plansPreloaded = true
      void import('./PlansPage.jsx').catch((error) => {
        console.error('No se pudo precargar la página de planes.', error)
      })
      void import('../../services/serviceRequestService.js')
        .then(({ getPublicPlansAndRates }) => getPublicPlansAndRates())
        .catch((error) => {
          console.error('No se pudieron precargar los planes y tarifas.', error)
        })
    }
    const sections = sectionIds
      .map((sectionId) => document.getElementById(sectionId))
      .filter(Boolean)
    const observer = new IntersectionObserver(
      (entries) => {
        const visibleSections = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (first, second) =>
              second.intersectionRatio - first.intersectionRatio,
          )

        if (visibleSections[0]) {
          setActiveSection(visibleSections[0].target.id)
        }
      },
      { rootMargin: '-96px 0px -60% 0px', threshold: 0.1 },
    )
    const plansSection = document.getElementById('planes')
    const plansPreloadObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          preloadPlans()
          plansPreloadObserver.disconnect()
        }
      },
      { rootMargin: '600px 0px' },
    )

    sections.forEach((section) => observer.observe(section))
    if (plansSection) plansPreloadObserver.observe(plansSection)
    return () => {
      observer.disconnect()
      plansPreloadObserver.disconnect()
    }
  }, [])

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link
            aria-label="Radhames Car Services, inicio"
            className="inline-flex min-w-0"
            to="/"
            onClick={closeMenu}
          >
            <BrandLogo />
          </Link>

          <button
            aria-controls="customer-navigation"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}
            className="grid size-10 place-items-center rounded-lg border border-slate-200 text-slate-700 md:hidden"
            onClick={() => setMenuOpen((isOpen) => !isOpen)}
            type="button"
          >
            <Icon name={menuOpen ? 'close' : 'menu'} />
          </button>

          <nav
            aria-label="Navegación principal"
            className={`${menuOpen ? 'absolute inset-x-0 top-[75px] flex border-b border-slate-200 bg-white px-5 pb-5 shadow-lg md:static md:flex md:border-0 md:p-0 md:shadow-none' : 'hidden md:flex'} flex-col gap-2 md:flex-row md:items-center md:gap-8`}
            id="customer-navigation"
          >
            <a
              aria-current={activeSection === 'inicio' ? 'location' : undefined}
              className={`nav-link ${activeSection === 'inicio' ? 'nav-link-active' : ''}`}
              href="#inicio"
              onClick={() => selectSection('inicio')}
            >
              Inicio
            </a>
            <a
              aria-current={activeSection === 'servicios' ? 'location' : undefined}
              className={`nav-link ${activeSection === 'servicios' ? 'nav-link-active' : ''}`}
              href="#servicios"
              onClick={() => selectSection('servicios')}
            >
              Grúa
            </a>
            <a
              aria-current={activeSection === 'planes' ? 'location' : undefined}
              className={`nav-link ${activeSection === 'planes' ? 'nav-link-active' : ''}`}
              href="#planes"
              onClick={() => selectSection('planes')}
            >
              Planes
            </a>
            <a
              aria-current={activeSection === 'contacto' ? 'location' : undefined}
              className={`nav-link ${activeSection === 'contacto' ? 'nav-link-active' : ''}`}
              href="#contacto"
              onClick={() => selectSection('contacto')}
            >
              Contacto
            </a>
            <div className="mt-2 flex flex-col gap-2 md:mt-0 md:flex-row">
              <CustomerAccountActions onNavigate={closeMenu} />
            </div>
          </nav>
        </div>
      </header>

      <main>
        <section
          aria-labelledby="hero-title"
          className="relative isolate overflow-hidden bg-slate-50"
          id="inicio"
        >
          <div className="absolute -right-36 -top-52 -z-10 size-[520px] rounded-full border-[75px] border-blue-100/70" />
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:py-32">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white px-3.5 py-2 text-xs font-semibold tracking-wide text-blue-800 shadow-sm">
                Servicio exclusivo de grúa en Panamá
              </span>
              <h1
                className="mt-7 max-w-2xl text-4xl font-semibold leading-[1.1] tracking-[-0.045em] text-slate-950 sm:text-5xl lg:text-6xl"
                id="hero-title"
              >
                Un imprevisto en el camino no tiene que detenerte.
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
                Conoce el servicio de grúa que estamos preparando para
                conductores de Ciudad de Panamá y Panamá Oeste.
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <a
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-blue-800 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                  href="#servicios"
                >
                  Conocer el servicio
                  <Icon name="arrow-right" />
                </a>
                <a
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                  href="#cobertura"
                >
                  Conocer cobertura
                </a>
              </div>
              <p className="mt-5 text-xs leading-5 text-slate-500">
                Las solicitudes autenticadas están disponibles. Los pagos en
                línea todavía no están activados.
              </p>
            </div>

            <div className="relative mx-auto w-full max-w-lg">
              <div
                aria-hidden="true"
                className="absolute -left-7 top-12 size-20 rounded-3xl bg-red-100"
              />
              <div
                aria-hidden="true"
                className="absolute -bottom-6 -right-5 size-28 rounded-full bg-blue-100"
              />
              <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_24px_70px_-30px_rgba(15,35,70,0.28)] sm:p-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-950">
                      Servicio de grúa
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Traslado de vehículos que no pueden continuar
                    </p>
                  </div>
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800">
                    <Icon name="shield" />
                  </span>
                </div>
                <div className="mt-7 space-y-3">
                  <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white text-blue-800 shadow-sm">
                      <Icon name={towingService.icon} />
                    </span>
                    <span className="text-sm font-medium text-slate-800">
                      Traslado de tu vehículo
                    </span>
                    <Icon
                      className="ml-auto text-blue-800"
                      name="arrow-right"
                    />
                  </div>
                </div>
                <div className="mt-6 flex items-center gap-3 border-t border-slate-100 pt-5">
                  <Icon className="text-blue-800" name="map-pin" />
                  <p className="text-xs leading-5 text-slate-500">
                    Cobertura inicial proyectada en Ciudad de Panamá y Panamá
                    Oeste
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="services-title"
          className="scroll-mt-24 px-5 py-20 sm:px-8 sm:py-24"
          id="servicios"
        >
          <div className="mx-auto max-w-7xl">
            <div className="max-w-2xl">
              <p className="section-eyebrow">Servicio de grúa</p>
              <h2 className="section-title" id="services-title">
                Apoyo cuando tu vehículo no puede continuar
              </h2>
              <p className="section-description">
                El servicio de asistencia de esta plataforma es el traslado de
                vehículos mediante grúa. Puedes crear una solicitud desde tu
                cuenta y compartir la ubicación del vehículo.
              </p>
            </div>
            <div className="mt-11 max-w-3xl">
              <ServiceCard {...towingService} />
            </div>
          </div>
        </section>

        <section
          aria-labelledby="coverage-title"
          className="scroll-mt-24 border-y border-slate-200 bg-slate-50 px-5 py-16 sm:px-8 sm:py-20"
          id="cobertura"
        >
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="max-w-2xl">
              <p className="section-eyebrow">Cobertura inicial proyectada</p>
              <h2 className="section-title" id="coverage-title">
                Cerca de las rutas que recorres
              </h2>
              <p className="section-description">
                El lanzamiento se está planificando para Ciudad de Panamá y
                sectores de Panamá Oeste. La disponibilidad real se confirmará
                cuando el servicio esté operativo.
              </p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
              {coverageAreas.map((area) => (
                <li
                  className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800"
                  key={area}
                >
                  <Icon className="text-blue-800" name="map-pin" />
                  {area}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="plans-title"
          className="scroll-mt-24 px-5 py-20 sm:px-8 sm:py-24"
          id="planes"
        >
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto max-w-2xl text-center">
              <p className="section-eyebrow">Planes de asistencia</p>
              <h2 className="section-title" id="plans-title">
                Beneficios claros, antes de elegir
              </h2>
              <p className="section-description mx-auto">
                Los planes y precios activos se publican únicamente después de
                ser configurados desde el panel administrativo. No mostramos
                tarifas estimadas.
              </p>
            </div>
            <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-blue-100 bg-blue-50/70 p-6 sm:p-8">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-white text-blue-800 shadow-sm">
                  <Icon name="info" />
                </span>
                <div>
                  <h3 className="font-semibold text-slate-950">
                    Planes en preparación
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Estamos definiendo las opciones de membresía y las tarifas
                    para el servicio de grúa. Los detalles estarán disponibles
                    antes de habilitar cualquier compra.
                  </p>
                </div>
                <Link
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 text-sm font-semibold text-blue-900 transition hover:border-blue-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 sm:ml-auto"
                  to="/planes"
                >
                  Ver planes y tarifas
                  <Icon name="arrow-right" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="access-title"
          className="scroll-mt-24 bg-blue-950 px-5 py-16 text-white sm:px-8 sm:py-20"
          id="acceso"
        >
          <div className="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold tracking-wide text-blue-200">
                Área de clientes
              </p>
              <h2
                className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl"
                id="access-title"
              >
                Tus solicitudes de grúa, en un solo lugar.
              </h2>
              <p className="mt-4 text-sm leading-6 text-blue-100 sm:text-base">
                {session || authLoading
                  ? 'Consulta tu cuenta, solicita una grúa y revisa el progreso de tus servicios.'
                  : 'Regístrate o inicia sesión para enviar solicitudes de grúa y consultar su progreso.'}
              </p>
            </div>
            <Link
              className="inline-flex min-h-12 w-fit items-center justify-center gap-2 rounded-lg bg-white px-5 text-sm font-semibold text-blue-950 transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              to={session || authLoading ? '/dashboard' : '/registro'}
            >
              {authLoading
                ? 'Cargando cuenta...'
                : session
                  ? 'Ir a mi cuenta'
                  : 'Crear cuenta'}
              <Icon name="arrow-right" />
            </Link>
          </div>
        </section>

        <section
          aria-labelledby="contact-title"
          className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-20"
          id="contacto"
        >
          <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <p className="section-eyebrow">Contacto</p>
              <h2 className="section-title" id="contact-title">
                Estamos preparando el lanzamiento
              </h2>
              <p className="section-description">
                Los canales oficiales de atención se publicarán cuando el
                servicio esté listo para recibir solicitudes.
              </p>
            </div>
            <a
              className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-800 hover:text-blue-950"
              href="#inicio"
            >
              Volver al inicio
              <Icon name="arrow-up" />
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 px-5 py-7 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <BrandLogo size="sm" />
          <span>
            Información preliminar. La disponibilidad y las tarifas se
            confirmarán antes del lanzamiento.
          </span>
        </div>
      </footer>
    </div>
  )
}

export default CustomerHomePage
