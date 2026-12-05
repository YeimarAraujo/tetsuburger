# Seguimiento de entregas

El seguimiento empieza cuando el pedido está `EN_CAMINO` y la app envía GPS para una asignación interna `ASSIGNED`. Se desactiva de forma predeterminada mediante `delivery_live_tracking_enabled`. La aplicación decide cuándo pedir permiso al sistema operativo y cuándo enviar una muestra.

`POST /api/v1/driver/deliveries/{id}/location` recibe `version`, `latitude`, `longitude`, `accuracy` en metros, `capturedAt` en ISO 8601, y acepta `heading` y `speed` opcionales. La base de datos valida repartidor, versión, vigencia de captura y estado, con bloqueo en el mismo orden que el despacho. Ignora muestras desordenadas o con menos de cuatro segundos entre recepciones. El endpoint limita a veinte envíos por minuto y repartidor.

El tablero Domiciliarios usa la ubicación más reciente para cada pedido en camino. Muestra la hora en Bogotá y la precisión recibida, y abre el punto en Google Maps. El canal Realtime filtra por ID de asignación y el acceso se restringe al personal. La consulta periódica cubre la expiración de señal y la pérdida de conexión. Las muestras con más de dos minutos se ocultan.

La base conserva una fila por asignación y la elimina al despachar a otra persona, al cambiar la versión, al terminar o cancelar, o al desactivar el seguimiento. El proveedor de rutas consulta la muestra reciente para ofrecer distancia y tiempo restantes. Durante la recogida se usa la cocina como destino. Al salir, se usa la ubicación confirmada en la cotización, si existe. Si faltan coordenadas o falla el proveedor, se ofrece un enlace a Maps con la dirección disponible. La tarifa del pedido sigue su cálculo comercial.

## Verificación pendiente con dispositivo

Valida operación con la app visible, pantalla bloqueada, Google Maps abierto, permisos revocados, ahorro de batería y red interrumpida. Comprueba reasignación mientras el GPS está en ejecución y ausencia de eventos de la versión anterior. La visualización administrativa abre Google Maps por enlace. El mapa de varios repartidores embebido requiere una integración adicional.

[Guía de Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)
