# Estado de Tetsu Delivery

| Área | Estado |
| --- | --- |
| Directorio y corte | Flujo local con pruebas SQL de tarifa y pago directo |
| Oferta, asignación y cierre móvil por transferencia | Integrado con el flujo existente de pedidos y caja |
| Tarifas y cotización | Integración local de checkout y panel en la rama |
| Proveedor externo | Costo por pedido y diferencia logística del día en Domiciliarios |
| Android, GPS, Google y FCM | Código local. Validación operativa depende de la configuración del negocio |
| Producción | Activación pendiente |

### Alcance pendiente

El seguimiento administrativo muestra ubicación por pedido con enlace a Maps. El mapa consolidado, el rastreo público de clientes y el registro de pagos a empresas externas quedan pendientes. La app usa consulta periódica y aviso push para actualizar su estado. El alta de cuentas de reparto se hace en Supabase Auth y se vincula en el directorio.

