const adminNavigation = [
  {
    path: '/admin/mapa',
    label: 'Mapa en tiempo real',
    title: 'Mapa en tiempo real',
    icon: 'map',
    description:
      'Mapa base con MapLibre y OpenFreeMap; muestra exclusivamente operadores conectados y solicitudes reales.',
  },
  {
    path: '/admin/solicitudes',
    label: 'Solicitudes',
    title: 'Solicitudes de grúa',
    icon: 'clipboard',
    description:
      'Consulta, asigna y actualiza solicitudes de grúa registradas.',
  },
  {
    path: '/admin/operadores',
    label: 'Operadores',
    title: 'Operadores',
    icon: 'tow',
    description:
      'Registra operadores, sus grúas, cobertura y vínculo con cuentas autorizadas.',
  },
  {
    path: '/admin/clientes',
    label: 'Clientes',
    title: 'Clientes',
    icon: 'users',
    description:
      'Consulta perfiles y actividad de clientes con permisos administrativos.',
  },
  {
    path: '/admin/membresias',
    label: 'Membresías',
    title: 'Membresías',
    icon: 'shield',
    description:
      'Configura planes y consulta membresías sin activar compras o pagos no verificados.',
  },
  {
    path: '/admin/pagos',
    label: 'Pagos',
    title: 'Pagos',
    icon: 'credit-card',
    description:
      'No hay pagos ni integración con pasarelas habilitados en esta etapa.',
  },
  {
    path: '/admin/tarifas',
    label: 'Tarifas',
    title: 'Tarifas de grúa',
    icon: 'dollar',
    description:
      'Configura la tarifa base única de USD 45.00.',
  },
  {
    path: '/admin/cobertura',
    label: 'Cobertura',
    title: 'Polígono de cobertura',
    icon: 'map',
    description:
      'Define en el mapa el polígono GPS que determina si una solicitud necesita cotización adicional.',
  },
  {
    path: '/admin/reportes',
    label: 'Reportes',
    title: 'Reportes',
    icon: 'chart',
    description:
      'Los reportes estarán disponibles cuando existan solicitudes y transacciones reales.',
  },
  {
    path: '/admin/usuarios',
    label: 'Usuarios administrativos',
    title: 'Usuarios administrativos',
    icon: 'user',
    description:
      'La administración de usuarios y roles requiere el backend seguro y la tabla administrativa.',
  },
  {
    path: '/admin/configuracion',
    label: 'Configuración',
    title: 'Configuración',
    icon: 'settings',
    description:
      'Las opciones operativas se configurarán cuando estén definidos los servicios administrativos.',
  },
]

export default adminNavigation
