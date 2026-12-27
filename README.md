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
5. Confirma que las migraciones finalizaron sin error antes de probar las
   páginas privadas.
6. Despliega la función que calcula los operadores cercanos:
   `supabase functions deploy nearby-operators --project-ref <PROJECT_REF>`.
   Sin esta función, la pantalla de confirmación no puede mostrar las unidades
   cercanas, aunque el servidor todavía puede asignar una unidad al crear la
   solicitud.
7. Para mostrar distancia vial y llegada estimada con tráfico actual, configura
   `TOMTOM_ROUTING_API_KEY` como secreto con
   `supabase secrets set TOMTOM_ROUTING_API_KEY=TU_CLAVE`, reemplazando
   `TU_CLAVE` por la clave del proveedor, y despliega `operator-eta` con
   `supabase functions deploy operator-eta`. La clave nunca se guarda en Vite
   ni se envía al navegador. Sin el proveedor configurado, la interfaz explica
   que la estimación no está disponible; no inventa una ruta ni un tiempo.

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
  Dibujar rutas por calles requiere conectar un motor de rutas controlado por la
  empresa. También debe indicar la zona de recogida. El formulario de creación
  y el seguimiento de cada solicitud se muestran en pantallas separadas; el
  cliente ve únicamente sus solicitudes y la ubicación reciente del operador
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
  tener una grúa y GPS recibido durante los últimos dos minutos. El mapa administrativo muestra solo grúas
  conectadas, en verde si están disponibles y en rojo si atienden una
  asistencia; al seleccionar una grúa ocupada, los detalles muestran las
  direcciones guardadas para la recogida y el destino, nunca sus coordenadas.
  Desde el portal, el operador avanza la asistencia en orden: Aceptada (verde),
  Recogido (amarillo), Entregado (rojo) y Finalizado (gris). La asignación no
  cuenta como aceptación; el panel administrativo registra el operador y la
  hora en que aceptó. Realtime refleja los cambios y al finalizar libera la
  disponibilidad según la vigencia de su GPS.
- **Llegada estimada:** después de asignar un operador, el seguimiento del
  cliente consulta una ruta vial y el tiempo de viaje ajustado al tráfico actual
  con TomTom cada 30 segundos, cuando el proveedor tiene datos de tráfico para
  esa ruta. La distancia es por carretera, no en línea recta.
  La estimación requiere que el operador esté compartiendo GPS reciente y que
  `TOMTOM_ROUTING_API_KEY` esté configurada como secreto de la función de
  Supabase `operator-eta`; si falta GPS, tráfico o ruta, no se muestra un ETA
  inventado. TomTom puede requerir una cuenta con límites o costos según su
  plan; esto no afecta el mapa básico. El resultado es aproximado y puede
  variar por cambios en la vía.
- **Direcciones legibles:** si una solicitud solo tiene coordenadas GPS, las
  vistas del operador y de administración intentan resolver el nombre de la
  ubicación con Nominatim de OpenStreetMap. Las coordenadas no se imprimen como
  texto; se muestra una referencia legible o se indica que no pudo resolverse.
  La consulta se limita y se cachea en la sesión del navegador. Para tráfico
  alto, se debe usar un servicio de geocodificación con capacidad y límites
  adecuados para producción.
- **Ubicación:** compartir requiere autorización explícita del navegador. El
  portal no envía GPS en segundo plano; una aplicación móvil y los permisos de
  ubicación en segundo plano requieren desarrollo y pruebas adicionales.
- **Actualizaciones:** Realtime actualiza las vistas y hay consultas periódicas
  de respaldo. La migración agrega las tablas relevantes a la publicación
  `supabase_realtime` cuando existe.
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
una posición GPS. Los operadores desconectados, sin coordenadas o con una
posición de más de dos minutos no aparecen como disponibles.

Las migraciones son archivos locales: deben aplicarse explícitamente al
proyecto Supabase correcto. No se considera conectada ni lista para producción
una instalación hasta completar ese paso y verificar autenticación, RLS,
Realtime y permisos de los roles en el proyecto destino.
