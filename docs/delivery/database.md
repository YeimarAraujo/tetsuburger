# Base de datos

0048 agrega vínculo de identidad a `couriers`, ofertas a `orders` y el historial `delivery_assignments` / `delivery_assignment_events`. Un índice parcial limita a un trabajo abierto por pedido. La versión protege acciones móviles sobre un estado viejo. El bloqueo de la orden serializa la aceptación con asignaciones administrativas.

0049 agrega planes, zonas y cotizaciones. 0050 agrega dispositivos, ubicaciones y cola de avisos. Las tablas tienen RLS. Los repartidores reciben proyecciones controladas por la API y el personal autorizado consulta los datos desde el panel.
