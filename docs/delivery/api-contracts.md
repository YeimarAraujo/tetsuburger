# Contratos de API

Los recursos privados reciben `Authorization: Bearer <access_token>`. Las respuestas incluyen `success`, `requestId` y `data` o `error`. La API del repartidor usa `Cache-Control: private, no-store`.

Aceptación y cierre reciben la última `version` observada. Repetir una aceptación por el ganador o un cierre exitoso devuelve éxito sin duplicar movimientos. Una versión vencida requiere volver a consultar. Una oferta expone número de pedido, barrio cuando existe, tarifa y estado. [OpenAPI](openapi.yaml)

| Consulta | Datos devueltos |
| --- | --- |
| `/driver/me` | `id`, `name`, `available`, `dispatch_enabled` |
| `/driver/offers` | Lista con `id`, `version`, `status`, `mode`, `order_status`, `order_number`, `rate`, `neighborhood` y `delivered_at` |
| `/driver/active-delivery` | Trabajo asignado o `null`. Incluye `address`, `customer_name`, `customer_phone`, `payment_method` y `cash_to_collect` |
| `/driver/deliveries/history` | Hasta 50 trabajos completados del usuario, sin dirección ni contacto |
| `/delivery/quote` | `status`, `quoteId`, `fee`, `expiresAt` y `breakdown` según modalidad |
| `/delivery/zones` | Lista de zonas habilitadas con nombre, modo y centro opcional |
