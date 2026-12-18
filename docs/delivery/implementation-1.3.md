# Tetsu Delivery 1.3 · 17 de diciembre de 2026

## Estado de entrega

Migración 0062 aplicada directamente por SQL al Supabase vinculado. Se verificaron las cuatro publicaciones Realtime y el permiso para marcar recepción. El proyecto no usa el historial schema_migrations de la CLI. No volver a ejecutar 0062 sobre esta base. El código web está compilado en local y pendiente de publicar. Publicar la API antes de instalar la APK 1.3.0+5, firmada con esquema v2. El archivo se encuentra en tetsu_delivery/build/app/outputs/flutter-apk/app-release.apk.

## Operación

1. En Admin → Domiciliarios → Seguimiento, usa **Fijar cocina**. Selecciona y confirma el punto real de Calle 38 #24-38, La Manuelita, Valledupar. Una cotización con origen propio o un plan activo tiene prioridad en la ruta del domi. No se inventaron coordenadas.
2. Vincula la cuenta de cada domi interno. En el celular activa turno, permite alertas y enciende Compartir ubicación. Para iPhone instala /reparto desde Safari y abre la PWA desde la pantalla de inicio. Para salir, termina el turno. Los externos conservan proveedor y tarifa manuales.
3. Asigna en Pedidos o publica una oferta. Recibido indica que la app descargó la asignación y confirmó la recepción. Aceptado requiere una acción del domi. Tomar una oferta cuenta como aceptación. La salida sigue el cambio a En camino del pedido. El aviso abre el turno con el pedido seleccionado, sujeto a que aún esté asignado.
4. Desde el pedido, llama o abre uno de los dos mensajes en WhatsApp. El cliente decide si comparte su ubicación. El sistema valida el formato del número, pero WhatsApp determina si existe una cuenta. Con un pin se puede trazar el recorrido. Sin coordenadas no se calcula una distancia ficticia.
5. Pulsa **Pedido entregado**. Se guarda la hora y se calcula la duración desde la salida cuando ambas fechas existen. Se conserva la confirmación de caja para efectivo o mixto y el cierre anterior por transferencia. Ningún movimiento de caja se genera por recibir o aceptar.
6. En Pedidos abre **Cocina** o **Despacho**. Comprueba la vista previa y usa Imprimir o Compartir PNG. Para la S1 abre el PNG en su app. Ancho de imagen de 384 px y área de impresión de 48 mm. Ajustar el rollo en el controlador. Las referencias se imprimen como parte de la dirección o notas registradas. Se incluyen adicionales y ajustes manuales del consumo total. No hay controlador Bluetooth directo. El límite de imagen es 16.000 px de alto.

## Arquitectura y privacidad

- orders conserva preparación y cierre. delivery_assignments conserva el vínculo y los tiempos received_at, accepted_at, departed_at, handed_at. delivery_assignment_events registra las transiciones. Bloqueos de fila y versiones impiden que otro domi tome una asignación vigente.
- delivery_signals entrega una revisión privada por cuenta, sin datos del cliente. El turno se consulta con sesión válida al recibir cambios, al reconectar y periódicamente. Se mantiene la cola de reintentos móvil. El panel lee pedidos y asignaciones y actualiza marcadores Leaflet sin reconstruir el mapa.
- delivery_latest_locations guarda una posición por domi. No se creó un historial de trayectos. Objetivos de transmisión en movimiento, detenido y disponible de 1, 15 y 30 segundos respectivamente. Se filtran lecturas imprecisas, fuera de orden, caducadas o con saltos anómalos. Se indica GPS vencido a los 90 segundos. Al entregar se elimina la posición ligada al pedido. Si el turno continúa, puede volver el GPS de disponibilidad. Al salir se detiene. La limpieza programada elimina registros de más de 15 minutos. Sin programador pueden permanecer hasta actualizarse o terminar el turno.
- El Android nativo solicita ubicación con servicio visible. El sistema puede limitarlo al bloquear, cerrar o ahorrar batería. La PWA pausa el envío al ocultarse. La configuración nativa de iOS requiere compilación, firma y validación en un Mac o CI de Apple. No se produjo IPA.
- Rutas desde GPS vigente hacia destinos georreferenciados. Se reutiliza la estimación hasta que haya desplazamiento de 250 m o transcurran cinco minutos, con al menos 65 segundos entre intentos del panel. El tiempo y la distancia son estimaciones. Los avisos se agrupan por asignación y tipo. Los reintentos de red o varios dispositivos no permiten garantizar una única alerta audible en todos los casos.

## Configuración de producción

- Mantener NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY y la clave de servicio privada del servidor. En Flutter configurar SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, APP_ENV=production, DELIVERY_GPS_ENABLED=true y TETSU_API_BASE_URL=https://tetsuburger.vercel.app.
- Configurar GEOAPIFY_API_KEY en servidor o un OSRM_BASE_URL propio. Sin ambos se usa el servidor demostrativo de OSRM. Para producción evitar depender de ese servidor. DELIVERY_KITCHEN_MAPS_ADDRESS permite sustituir la dirección predeterminada.
- Android requiere FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL y FIREBASE_PRIVATE_KEY en servidor. Recompilar la APK con FIREBASE_PROJECT_ID, FIREBASE_APP_ID, FIREBASE_ANDROID_API_KEY y FIREBASE_SENDER_ID públicos de la app. La APK generada no incluye estos datos, por lo que solo dispone de avisos en la app. Ninguna clave privada debe incluirse en el cliente.
- PWA usa web-push 4 y @types/web-push 3.6.4. Generar un único par VAPID con la herramienta de web-push en un entorno privado. Configurar NEXT_PUBLIC_DELIVERY_VAPID_KEY antes de compilar y DELIVERY_VAPID_PRIVATE_KEY y DELIVERY_VAPID_SUBJECT (mailto del responsable) en servidor. Habilitar avisos en el perfil de la PWA instalada.
- Definir DELIVERY_PUSH_WORKER_SECRET. Programar cada minuto POST /api/v1/internal/delivery/push con Authorization Bearer seguido del secreto para reintentos y limpieza. Las acciones de despacho también solicitan procesamiento inmediato. Habilitar Avisos de pedidos desde Admin tras configurar el proveedor. Push estaba desactivado en la base al verificar.
- Revisar antes del despliegue la advertencia emitida por Next.js 16.4.2 sobre la versión instalada. No se cambió la versión del framework.

## Validación

- Compilación de producción Next y análisis TypeScript correctos. ESLint sobre archivos cambiados sin errores. RLS versionado en 49 de 49 tablas.
- Vitest 190 de 191. Falla la expectativa previa de comuna 4, que espera 7.000 COP frente a los 6.000 configurados. Tarifa intacta. Se probaron enlaces, fases, tiempo, dominios push, clic con navegador cerrado simulado y ambas comandas con canvas simulado. Prueba lógica de 10.800 muestras de tres domis y duplicados. No mide rendimiento de red ni fotogramas del mapa.
- Flutter 19 de 19. Incluye cola tras desconexión, recepción selectiva, historial privado y permiso denegado. APK release compilada y firma verificada.
- scripts/check-dispatch.mjs --installed genera SQL para ejecutar en una transacción con rollback usando copias temporales de las funciones y tablas vacías. Se validaron conflictos secuenciales, aceptación repetida, recepción, salida, entrega con efectivo, eliminación del GPS, cancelación, cambio de domi, turno, externos y rechazo de lecturas. La asignación contable está sustituida en esta prueba. No se insertaron pedidos reales.
- Pendiente de prueba piloto con tres cuentas y equipos físicos. Verificar sonido en primer plano, push en segundo plano, clic con app cerrada, GPS bloqueado, pérdida y retorno de red, marcadores simultáneos, cambio de asignación, caja y salida en impresora S1. No se enviaron mensajes a clientes.

## Consumo y costos

A un envío por segundo, tres domis en movimiento durante una hora pueden generar 10.800 llamadas GPS más consultas de autenticación, escrituras y mensajes por suscriptor. Revisar [Supabase Realtime](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages) y el consumo de funciones y tráfico de Vercel. El gasto de rutas depende de los créditos de [Geoapify](https://www.geoapify.com/pricing/) o del alojamiento de OSRM. [Firebase Cloud Messaging](https://firebase.google.com/pricing) se ofrece sin cargo por mensajería. La entrega de avisos web consume recursos del servidor. Se usan teselas de OpenStreetMap sujetas a su [política de uso](https://operations.osmfoundation.org/policies/tiles/). No se habilitó facturación de Google Maps.

## Archivos modificados o añadidos

```text
package-lock.json
package.json
public/reparto-sw.js
src/app/admin/(protected)/domiciliarios/page.tsx
src/app/admin/(protected)/pedidos/page.tsx
src/app/api/v1/driver/deliveries/[id]/location/route.ts
src/app/api/v1/driver/deliveries/[id]/route/route.ts
src/app/api/v1/driver/devices/route.ts
src/app/api/v1/internal/delivery/push/route.ts
src/components/admin/delivery-provider-controls.tsx
src/components/admin/orders/kitchen-ticket.tsx
src/components/admin/orders/orders-board.tsx
src/features/couriers/actions.ts
src/features/delivery/delivery-push.ts
src/features/delivery/driver-api.ts
src/features/delivery/provider-settings.ts
src/features/delivery/reparto.module.css
src/features/orders/board-actions.ts
src/pages/reparto.tsx
tetsu_delivery/android/app/src/main/AndroidManifest.xml
tetsu_delivery/android/app/src/main/kotlin/com/tetsuburger/delivery/MainActivity.kt
tetsu_delivery/ios/Podfile
tetsu_delivery/ios/Runner/Info.plist
tetsu_delivery/lib/core/driver_api.dart
tetsu_delivery/lib/features/dashboard/dashboard.dart
tetsu_delivery/lib/features/deliveries/delivery.dart
tetsu_delivery/lib/features/location/location_sharing.dart
tetsu_delivery/lib/features/navigation/route_screen.dart
tetsu_delivery/lib/features/notifications/driver_push.dart
tetsu_delivery/pubspec.yaml
public/tetsu_dispatch.wav
scripts/check-dispatch.mjs
src/app/api/v1/admin/delivery/fleet/route.ts
src/app/api/v1/driver/received/route.ts
src/app/api/v1/driver/shift/route.ts
src/components/admin/fleet.tsx
src/features/delivery/dispatch-push.ts
src/features/delivery/dispatch-ui.test.ts
src/features/delivery/logistics.test.ts
src/features/delivery/logistics.ts
src/features/delivery/web-subscription.ts
supabase/migrations/0062_dispatch_live.sql
tetsu_delivery/android/app/src/main/res/raw/tetsu_dispatch.wav
tetsu_delivery/test/logistics_test.dart
docs/delivery/implementation-1.3.md
```
