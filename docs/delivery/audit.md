# Auditoría de Tetsu Delivery

La rama local `feature/tetsu-delivery` parte de `aa43665`. El árbol de trabajo ya incluye cambios de liquidación y las migraciones locales 0045–0047. La web, el panel y las operaciones de caja viven en Next.js y Supabase. Pedidos consume los cambios de `orders` por Realtime. El directorio, la tarifa por pedido y el registro de efectivo ya existen.

| Área | Punto de partida | Ampliación |
| --- | --- | --- |
| Despacho | Operador elige un domiciliario o marca servicio externo | Oferta a internos con un único ganador y asignación directa desde el tablero |
| Tarifas | Cobro manual o pendiente, con subsidio explícito | Cotización versionada con alternativa manual |
| Liquidaciones | Importes por pedido y corte en Bogotá | Reutilizar los mismos importes y movimientos al entregar desde la app |
| Acceso | Personal administrativo autenticado | Cuenta de reparto vinculada al directorio y API privada |
| Seguimiento | Estados del pedido | Ubicación durante la entrega activa y adaptadores de rutas y notificaciones |

La base de datos es la fuente de verdad. Una oferta no expone datos de contacto. Los valores de Maps, FCM y el origen de operación se configuran en el entorno correspondiente.
