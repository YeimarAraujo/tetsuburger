# Pruebas

Ejecutar `npm test`, `npm run check:rls`, `npx next typegen` y `npx tsc --noEmit`. Aplicar los archivos de `supabase/migrations` ordenados por número a una base desechable y luego ejecutar `supabase/tests`. Cada prueba SQL revierte sus datos.

La validación de operación debe incluir dos sesiones aceptando el mismo pedido, reintento tras red intermitente, cierre en Bogotá, cobro en efectivo y subsidio, permiso GPS, recepción de FCM y alertas desactivadas.

Con Supabase local en ejecución, aplica las migraciones al entorno de pruebas y ejecuta cada archivo con `psql "$env:TETSU_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f <archivo>`. `TETSU_TEST_DATABASE_URL` debe ser la URL de la base local desechable. La ejecución con PGlite usó esquemas mínimos para Auth y Storage y la publicación `supabase_realtime`.

| Caso | Evidencia local | Aceptación pendiente |
| --- | --- | --- |
| Dos repartidores aceptan el mismo pedido | SQL prueba ganador y rechazo posterior del segundo | Lanzar ambas solicitudes a la vez con dos cuentas reales |
| El mismo cierre llega dos veces | SQL verifica una entrega y una vez el importe en caja | Cortar la red tras confirmar y revisar la cola del dispositivo |
| $6.000 recibidos directamente | SQL verifica abono directo y saldo pendiente | Confirmar la operación desde el tablero con un pedido de prueba |
| $7.000 de subsidio | SQL verifica saldo completo y cobro de cliente en $0 | Revisar el detalle visible del pedido y el CSV |
| Reasignación con sesión anterior abierta | SQL verifica control de asignación y versión | Abrir dos dispositivos y verificar retiro del acceso anterior |
| Cotización web vencida o alterada | SQL verifica vencimiento, integridad y consumo único | Confirmar los mensajes del checkout desde navegador móvil |
| GPS y FCM | SQL verifica seguimiento autorizado, expiración y cola de avisos | Probar permisos y recepción en Android real |
| Servicio externo | SQL verifica costo, precio al cliente y reasignación a interno | Validar la conciliación del proveedor en la operación diaria |
