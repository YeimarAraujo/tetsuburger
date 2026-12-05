# Estimación de consumo

Ejemplo para un piloto de 40 entregas diarias durante 30 días. Si se calculan dos cotizaciones y se consulta una ruta por entrega, serían hasta 2.400 geocodificaciones y 3.600 solicitudes de rutas al mes. Los pedidos con tarifa fija y el uso del enlace de navegación reducen esas llamadas. Son supuestos de volumen, sin datos históricos de operación.

Google publica cupos mensuales por SKU. En el ejemplo, Routes Essentials quedaría dentro del cupo publicado de 10.000 eventos. Revisa qué SKU generan el modo y funciones habilitados, suma el consumo de otros proyectos de la cuenta y consulta la lista de precios antes de configurar cuotas. [Lista de precios de Google Maps Platform](https://developers.google.com/maps/billing-and-pricing/pricing)

Con una muestra GPS media cada 15 segundos durante 20 minutos se generarían unas 96.000 actualizaciones mensuales para 1.200 pedidos. La aplicación permite intervalos de 7 segundos en movimiento y 25 segundos en reposo. El consumo de Realtime también depende de cuántas sesiones reciben cada actualización. [Uso de mensajes Realtime de Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages)

FCM no cobra por el envío de mensajes. El proceso que despacha la cola, la base de datos y el alojamiento web tienen su propio consumo. [Firebase Cloud Messaging](https://firebase.google.com/products/cloud-messaging)
