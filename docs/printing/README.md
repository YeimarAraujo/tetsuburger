# Tetsu Print — integración web / Windows v0.4.0

## Arquitectura

Pedidos → cola PostgreSQL con metadatos → API HTTPS de Tetsu Web → Tetsu Print → BLE S1.
Nunca almacenar la comanda PNG/PDF ni duplicar sus datos personales en Supabase.
El contenido se obtiene del pedido vigente al reclamarlo; la vista web y Windows comparten las mismas líneas de la copia cliente. Windows dibuja a 384 px con Arial Bold (o fuente alternativa). El transporte de la v0.2.0 no cambia.

**Modo automático:** entra a la cola cuando el pedido pasa a CONFIRMADO; no afecta el checkout pendiente. Deshabilitado por defecto. Trabajos que aún no se han reclamado se cancelan si el pedido se cancela; los automáticos que ya están entregados o en camino se omiten al reclamarlos.
**Modo manual:** botón en la vista previa (pedido confirmado o posterior). Registra la misma cola; si ya existe trabajo, muestra su estado. Copia explícita con confirmación y marca COPIA.
**Práctica y pendientes:** el desarrollo local permite imprimir la copia cliente ficticia desde la vista normal y el laboratorio multidispositivo vía el perfil ENSAYO físico (127.0.0.1:47652). No se encola en producción. En producción el laboratorio conserva la vista y la impresión del navegador, sin accionar la cola real.
**Importante:** impresión por navegador es independiente de la cola; no usar ambas salvo copia intencional. Se imprime únicamente la copia cliente, con logo, QR del menú y teléfono completo. El documento no es una factura.

## Despliegue en orden

1. Revisar los cambios locales y repetir la suite completa, build, auditoría y cobertura RLS. El protocolo de reclamo v2 requiere desplegar juntos la API nueva y el agente v0.4.0. Pausar y cerrar el agente anterior primero.
2. Ejecutar `supabase/migrations/0068_kitchen_print_queue.sql` primero en Supabase de pruebas. Valida los permisos con usuarios anon, authenticated y service_role. No ejecutar dos veces la migración ni editar migraciones históricas. Aplicar luego a producción con el sistema automático todavía apagado.
3. En Windows instalar Tetsu Print 0.4.0 (ZIP de la entrega, extraer completo, Instalar.bat y TetsuPrint.bat; si generas EXE conservar su carpeta _internal). En Configuración > Tetsu Burger · Comandas web, conservar la vinculación existente o, si nunca se vinculó, generar vinculación. Se genera un token aleatorio de 256 bits protegido por DPAPI CurrentUser; copiar solo el SHA-256.
4. En Vercel > Settings > Environment Variables, crear `TETSU_PRINT_TOKEN_SHA256` con el hash de 64 caracteres, scope Production. No usar NEXT_PUBLIC_. No introducir una service_role en el PC. Desplegar de nuevo. El agente utiliza por defecto https://tetsuburger.vercel.app/api/tetsu-print. Para una prueba con otra instancia se debe compilar un agente separado cuya constante ENDPOINT apunte al dominio HTTPS de pruebas y usar credencial y datos separados; no usar credencial de producción en Preview.
5. Consultar los trabajos pendientes de la cola real antes de activarla. Conectar la S1 y activar la cola en Tetsu Print. Desde el tablero usar un pedido de prueba controlado confirmado (no el modo PRUEBA), abrir Copia cliente y pulsar Enviar copia a Tetsu Print. Actualizar estado; comprobar papel físicamente y confirmar en Windows. Verificar que repetir Enviar no crea otra copia.
6. Solo después de verificar, activar automático desde SQL Editor como administrador:

```sql
update public.print_settings set auto_enabled=true where singleton=true;
```

Para detener nuevos trabajos automáticos:

```sql
update public.print_settings set auto_enabled=false where singleton=true;
```

Esto no cancela trabajos pendientes existentes. Pausar cola Windows para detener nuevos reclamos. Para revocar acceso, eliminar/rotar la variable de Vercel y desplegar de nuevo; volver a generar la vinculación en el PC. La rotación no modifica trabajos registrados.

## Estados y recuperación

- queued: esperando PC listo.
- dispatching: reclamo atómico; solo un envío a la vez.
- sent: transmisión BLE finalizada, no prueba que salió papel.
- confirmed: operador confirmó físicamente desde Windows.
- failed: error previo a envío físico.
- unknown: resultado incierto (app interrumpida, ACK perdido, timeout de 15 minutos). No se reintenta físicamente solo. Comprobar papel y pedir copia explícita si hace falta.
- cancelled: cancelado antes de enviar o pedido automático ya despachado/entregado.

Los ACK se guardan en SQLite y se sincronizan al recuperar internet, incluso con cola pausada. La app debe estar abierta, conectada al equipo y con cola activa para imprimir. No se reclama mientras la impresora no está lista. Intervalo base de sondeo 5 s, retroceso ante fallos 15–25 s. No abrir puertos locales; la API local v0.2 sigue opcional y desactivada por defecto. No se promete entrega exactamente una vez en papel: el protocolo BLE no aporta esa garantía. No se reenvía un trabajo incierto de manera automática.

La S1 mantiene su límite de raster validado de 1600 puntos: las comandas demasiado largas fallan sin recorte, en vez de imprimir contenido incompleto. Usar el método alternativo de la web si ocurre. La vista previa puede diferir ligeramente en saltos de línea según fuentes.

## Retención, seguridad y mantenimiento

- RLS habilitada; sin acceso de anon/authenticated a las nuevas tablas o RPC. Solo server-side service_role. Trigger definer de alcance fijo, search_path vacío; resto RPC invoker.
- Server Actions verifican sesión y allowlist ADMIN/OPERADOR; no aceptan actor, textos ni imágenes del navegador. API agente valida Bearer comparando SHA-256 en tiempo constante, TLS y límites de solicitud. Respuesta no-store, sin redirecciones en cliente, únicamente líneas del recibo. Report exige UUID de trabajo + token de despacho.
- Índices de una impresión automática y una activa por pedido; idempotencia por UUID de solicitud; copias deben referenciar el último trabajo conocido, límite 3/min por pedido y 60/min por operador. El agente no tiene credenciales de la BD.
- Limpieza oportunista al consultar/reclamar (500 por ejecución), 30 días para sent/confirmed/cancelled. Los fallidos, inciertos y pendientes se conservan. Si se requiere limpieza independiente de la actividad, habilitar Supabase Cron en Dashboard y programar diariamente `select public.print_maintain();` como rol autorizado. No se habilita extensión ni cron automáticamente.
- El historial local puede contener datos de clientes (imagen); proteger la sesión Windows, separar el usuario de cocina, restringir acceso físico y configurar bloqueo de sesión. Solo las comandas web completadas y sincronizadas se eliminan del historial cuando pasan 30 días al abrir la app.
- Aplicar rate-limit WAF en Vercel al endpoint si está disponible; no registrar encabezados Authorization ni respuestas de comanda. No devolver secrets desde errores. Revisar accesos, rotar credencial y ejecutar auditorías de dependencias periódicamente.
- En cola se leen datos vigentes, no snapshot histórico. Una edición/cancelación posterior al reclamo puede no reflejarse en papel: verificar antes de preparar y usar copia si es necesario.

## Pruebas

```bash
npm ci
npm run test -- src/app/api/tetsu-print/route.test.ts src/app/api/tetsu-print/practice/route.test.ts src/features/orders/print-actions.test.ts src/features/delivery/dispatch-ui.test.ts
npm run check:rls
# En entorno de pruebas desechable (sin alterar lockfile ni añadir dependencia de producción):
npm install --no-save --package-lock=false @electric-sql/pglite
node scripts/test-print-queue.mjs
```

La prueba PGlite usa un esquema mínimo derivado del esquema real para validar la migración, permisos y estados sin credenciales. Debe complementarse ejecutando la migración completa y pruebas concurrentes contra Supabase staging, build y suite del repositorio completo, y prueba S1 física.

El propietario ya actualizó el lockfile de la rama de integración a Next 16.5.3 y reportó npm audit sin hallazgos antes de estos cambios. No se añadieron dependencias web. Volver a ejecutar npm audit y el build después de aplicar el parche. No se afirma ausencia de vulnerabilidades futuras ni certificación de seguridad.

## Ensayo físico local v0.4.0

- Cierra el agente normal. Abre Ensayo.bat (no Demo.bat). Su base y token son independientes, no vincula producción.
- Conecta S1, activa API local en el puerto fijo 47652 y copia su token con el botón Copiar. Activa la cola.
- En PowerShell, en el repositorio de la web, ejecuta:

```powershell
$env:TETSU_PRINT_PRACTICE_TOKEN = (Get-Clipboard).Trim()
npm run dev -- --hostname 127.0.0.1
```

- En http://127.0.0.1:3000 entra como ADMIN/OPERADOR y abre Copia cliente. Pulsa Imprimir copia cliente de prueba. Repite desde el laboratorio multidispositivo. El navegador debe registrar la solicitud en la web local, en el mismo PC; un teléfono externo puede participar en el laboratorio, no invocar la API local de impresión.
- El agente sólo acepta trabajos de ensayo con el formato customer-v2. No usa credenciales de la cola web real. Se usan nombre, teléfono y dirección ficticios; los datos comerciales seleccionados se conservan. Los ensayos incluyen marcas NO PREPARAR / NO COBRAR. Una solicitud con el mismo ID devuelve su estado; para una nueva prueba multidispositivo crea otro pedido de ensayo.
- El endpoint de ensayo sólo funciona en desarrollo, en origen loopback y con sesión de rol permitido. No escribe en print_jobs ni print_settings. La web local puede seguir consultando Supabase y usar las tablas existentes del laboratorio.
- El número real del cliente se imprime completo únicamente en pedidos reales de producción. No compartir la copia con terceros no autorizados.
- No se necesita nueva migración. No activar auto_enabled hasta verificar el papel y revisar los trabajos antiguos del entorno real.
