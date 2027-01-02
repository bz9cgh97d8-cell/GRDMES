# Radhames Car Services

Plataforma web para administrar solicitudes reales de grúa en Panamá. El
frontend está construido con React, Vite y JavaScript; Supabase proporciona
autenticación, base de datos, Row Level Security (RLS) y Realtime. Los mapas
usan MapLibre GL JS y OpenFreeMap, sin clave de Google Maps.

## Requisitos y desarrollo local

- Node.js 20.19+ o 22.12+
- npm

```sh
npm install
npm run dev
```

Verifica los cambios antes de desplegar:

```sh
npm run lint
npm run build
```

## Rutas principales

- `/`: portal público.
- `/planes`: planes y tarifas que estén activos en Supabase.
- `/acceso` y `/registro`: autenticación de clientes y usuarios de operador.
- `/dashboard`: perfil, membresías y tarifas del cliente.
- `/dashboard/solicitar`: formulario guiado y adaptable a móviles, en tres
  pasos, para crear una solicitud de grúa.
- `/dashboard/solicitudes`: historial de solicitudes del cliente.
- `/dashboard/solicitudes/:requestId`: pantalla independiente con el estado y
  la ubicación reciente del operador asignado.
- `/operador`: portal de operador autenticado; comparte GPS solo con permiso y
  mientras la página está abierta.
- `/admin/acceso`: inicio de sesión administrativo.
- `/admin`: panel con dashboard, mapa, solicitudes y gestión por rol.
- `/admin/operadores`: registro de operadores, vínculo de cuentas existentes y asignación de grúas.

El servicio ofrecido en la aplicación es **grúa**. No se crean clientes,
operadores, precios, pagos ni posiciones GPS ficticios.

## Configuración de Supabase

1. Copia `.env.example` como `.env.local`.
2. Configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con los valores del
   proyecto correcto.
3. Reinicia Vite cuando cambies las variables de entorno.
4. Aplica las migraciones, en orden, desde el SQL Editor del mismo proyecto:
   - `supabase/migrations/20261226154500_initial_schema.sql`
   - `supabase/migrations/20261226160000_operations_gps_memberships.sql`
   - `supabase/migrations/20261226162000_request_destination_coordinates.sql`
   - `supabase/migrations/20261226163000_operator_request_progress.sql`
   - `supabase/migrations/20261226170000_auto_assign_nearest_operator.sql`
   - `supabase/migrations/20261228190000_osrm_routes_coverage.sql`
   - `supabase/migrations/20261231160000_operator_location_heartbeat.sql`
   - `supabase/migrations/20270101211400_current_service_tracking_only.sql`
5. Confirma que las migraciones finalizaron sin error antes de probar las
   páginas privadas.
6. Configura un endpoint OSRM administrado por la empresa y guarda su URL base
   como secreto `OSRM_BASE_URL` en Supabase. No se envían coordenadas a un
   servidor público de demostración ni se requiere una API key de pago para el
   mapa básico.
7. Despliega ambas funciones que consumen ese endpoint:
   `supabase functions deploy nearby-operators --project-ref <PROJECT_REF>` y
   `supabase functions deploy operator-eta --project-ref <PROJECT_REF>`.
   Sin `nearby-operators`, la pantalla de confirmación no puede mostrar
   estimaciones de ruta. Sin `operator-eta`, el cliente, la administración y
   AppOperadores no compartirán rutas OSRM calculadas.

Las variables `VITE_` llegan al navegador. Nunca pongas
`SUPABASE_SERVICE_ROLE_KEY`, claves privadas ni datos bancarios en el frontend.
La clave pública tampoco reemplaza RLS. No se habilita compra en línea ni cobro
real: hace falta integrar y verificar primero una pasarela compatible con
Panamá mediante un backend seguro.

### Primer usuario propietario

La primera cuenta que se designe propietaria debe existir en Supabase Auth y
tener el rol administrativo `admin` en sus `app_metadata` antes de iniciar el
proceso. Con la tabla `admin_users` todavía vacía, esa cuenta puede abrir
`/admin/usuarios` y registrarse a sí misma como `owner`. Después, solo un
propietario activo puede conceder los demás roles. El backend impide desactivar
o degradar al último propietario. Los cambios de rol se reflejan en el token
cuando el usuario vuelve a iniciar sesión.

No concedas permisos mediante `user_metadata` ni agregues privilegios desde el
navegador. Si una cuenta existente muestra `Email not confirmed`, revisa su
estado en Authentication de Supabase; desactivar la confirmación solo cambia
registros futuros.

## Operación

- **Despacho:** en un solo mapa, el cliente fija la recogida con su GPS y luego
  marca el destino; los dos puntos quedan visibles y se guardan por separado.
  La tarifa base configurable de USD 45 cubre los recorridos operador-recogida
  y recogida-destino si ambos puntos están dentro del polígono editable desde
  `/admin/cobertura`; si alguno queda fuera, la solicitud requiere cotización
  adicional. La posición del operador no determina cobertura. El cliente ve
  únicamente sus solicitudes, la ruta y la ubicación reciente del operador
  asignado mientras el servicio sigue activo.
- **Operadores:** crea primero la cuenta desde Supabase Auth; en
  `/admin/operadores`, elige su perfil existente (nombre, teléfono e ID),
  registra los datos operativos y la grúa. La pantalla no crea cuentas ni
  contraseñas: usa `profiles.id` para vincular `operators.user_id`, y registra
  la unidad en `operator_vehicles.operator_id`. Las cuentas ya vinculadas a
  otro operador y las placas registradas no se pueden reasignar desde ese
  formulario. Las tablas `profiles`, `operators` y `operator_vehicles` se
  consultan/escriben con la sesión administrativa y sus políticas RLS; no se
  usa `service_role`. Solo los roles `owner`, `admin` y `operator_manager`
  pueden administrar operadores y grúas. Si se deja la opción sin vincular, el
  operador no podrá iniciar sesión en AppOperadores. Para ser asignable debe
  tener una grúa y una posición recibida durante los últimos dos minutos. El
  mapa administrativo conserva la última posición y determina el estado GPS
  por la comunicación confirmada, sin usar el movimiento: verde hasta 20 s,
  amarillo entre 20 y 60 s, gris cuando vence ese periodo y rojo cuando el
  teléfono confirma que el GPS está desactivado. La disponibilidad operativa
  se muestra aparte; al
  seleccionar una grúa ocupada, los detalles muestran las
  direcciones guardadas para la recogida y el destino, nunca sus coordenadas.
  Desde el portal, el operador avanza la asistencia en orden: Aceptada (verde),
  Recogido (amarillo), Entregado (rojo) y Finalizado (gris). La asignación no
  cuenta como aceptación; el panel administrativo registra el operador y la
  hora en que aceptó. Realtime refleja los cambios y al finalizar libera la
  disponibilidad según la vigencia de su GPS.
- **Rutas OSRM:** después de asignar un operador, el backend central calcula
  operador-recogida y recogida-destino con OSRM. Las distancias, duraciones y
  geometrías guardadas en Supabase se comparten con cliente, administración y
  AppOperadores; la segunda ruta no se mezcla con el seguimiento GPS. Si no hay
  GPS reciente, configuración OSRM o ruta válida, el sistema informa que no
  está disponible y no inventa distancias ni tiempos. Las duraciones OSRM no
  incluyen tráfico en vivo.
- **Direcciones legibles:** si una solicitud solo tiene coordenadas GPS, las
  vistas del operador y de administración intentan resolver el nombre de la
  ubicación con Nominatim de OpenStreetMap. Las coordenadas no se imprimen como
  texto; se muestra una referencia legible o se indica que no pudo resolverse.
  La consulta se limita y se cachea en la sesión del navegador. Para tráfico
  alto, se debe usar un servicio de geocodificación con capacidad y límites
  adecuados para producción.
- **Ubicación:** el portal web requiere permiso explícito y solo transmite
  mientras la página está activa; no ofrece seguimiento en segundo plano.
  AppOperadores usa Expo Location y la tarea nativa de ubicación de fondo. Su
  heartbeat foreground solicita actualizaciones cada 5 s; Android e iOS pueden
  espaciar o suspender las entregas según permisos, Doze, batería y estado del
  dispositivo.
- **Señal GPS:** la migración
  `20261231160000_operator_location_heartbeat.sql` separa
  `operators.last_location_at`, `last_heartbeat_at` y `gps_active`.
  `last_seen_at` conserva el significado previo de última posición recibida,
  para no cambiar los criterios de asignación existentes. Aplicar la migración
  antes de desplegar las versiones nuevas de AppOperadores y la web.
- **Actualizaciones:** Realtime actualiza las vistas y hay consultas periódicas
  de respaldo. El mapa usa el canal lógico `admin-operator-gps` para la
  persistencia visual GPS, separado de las suscripciones de solicitudes y
  administración. Sigue leyendo cambios de `operators` mediante el cliente
  Realtime compartido; Supabase no filtra estos eventos por columnas. La
  migración agrega las tablas relevantes a la publicación `supabase_realtime`
  cuando existe.
- **Membresías:** se pueden configurar planes sin precios precargados. La
  función transaccional valida vigencia/saldo y registra el uso al crear una
  solicitud con membresía. El navegador no puede modificar saldos ni emitir
  membresías. Las compras y activaciones de membresías no están habilitadas.
- **Pagos:** solo se consultan registros de transacciones. No se guardan números
  de tarjetas, no se aprueban pagos desde la interfaz y no se inicia ningún
  cobro. Las escrituras quedan reservadas para un backend verificado de la
  futura pasarela.

Los roles disponibles son `owner`, `admin`, `dispatcher`, `operator_manager`,
`finance` y `viewer`. Además de ocultar secciones en la interfaz, las políticas
RLS y las funciones del backend validan los permisos sensibles.

## Mapas y datos

El proveedor de mapas está aislado en `src/services/maps`, para facilitar su
reemplazo. La aplicación usa mapas de OpenFreeMap basados en OpenStreetMap. El
centro inicial de Ciudad de Panamá es solo el encuadre del mapa y no representa
una posición GPS. Las reglas de asignación requieren coordenadas y una posición
recibida durante los últimos dos minutos; el mapa puede conservar posiciones
más antiguas como referencia visual. Los marcadores de las grúas usan la
silueta transparente `public/tow-truck-marker.png`, con el color de estado
GPS aplicado al marcador. El mapa administrativo conserva MapLibre y OpenFreeMap
con su estilo cartográfico claro; el resto de mapas mantiene el estilo actual.
El panel usa `public/admin-carbon-red.png` como textura y
`public/admin-dashboard-panorama.jpg` como decoración de la cabecera del
dashboard de escritorio; en móvil conserva la fotografía
`public/admin-tow-transport.jpg`.

Las migraciones son archivos locales: deben aplicarse explícitamente al
proyecto Supabase correcto. No se considera conectada ni lista para producción
una instalación hasta completar ese paso y verificar autenticación, RLS,
Realtime y permisos de los roles en el proyecto destino.
