# Tetsu Delivery 1.2

## Cómo despachar

1. En Pedidos, marca el domicilio como Listo, verifica la tarifa y pulsa Ofrecer a domiciliarios disponibles. También puedes asignarlo directamente.
2. El domi activa su turno y toca Lo llevo yo. La primera aceptación válida asigna el pedido en el panel de administración. El cliente solo comparte sus datos de contacto con el repartidor asignado.
3. En el negocio marca el pedido En camino cuando salga. El domi abre la ruta y puede trazarla desde su GPS si el cliente indicó el pin. El cálculo puntual es independiente del seguimiento en vivo.
4. Al entregar pulsa Pedido entregado. Si cobró efectivo o el pago fue mixto debe entregar el recaudo al negocio. El panel conserva el pedido En camino y muestra el aviso hasta que el operador valide el dinero. En transferencia se conserva el cierre directo.
5. Historial muestra las últimas 50 entregas con sus tarifas. Las tarifas no son un comprobante de pago al repartidor.

## Instalación

Aplica 0057 después de las migraciones de reparto y publica la API junto con la web antes de distribuir la APK. En iPhone abre /reparto en Safari y agrégala a inicio.

El mapa usa OpenStreetMap. Al pedir el recorrido se envían coordenadas al motor de rutas. Configura GEOAPIFY_API_KEY en el servidor para Geoapify o indica en OSRM_BASE_URL el origen de un servidor OSRM propio. Sin configuración se usa el servidor público de demostración de OSRM para pruebas. Para producción usa un proveedor con capacidad garantizada. No publiques claves privadas en Flutter ni en variables NEXT_PUBLIC.

Sin pin, confirma la dirección con el cliente y abre la navegación externa. El pin de entrega es opcional e independiente de la tarifa del barrio.
