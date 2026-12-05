# Google Maps para Tetsu Delivery

## Claves y servicios

| Entorno | Variable | Uso |
| --- | --- | --- |
| Servidor Next.js | `GOOGLE_MAPS_SERVER_KEY` | Routes API y Geocoding API |
| Navegador | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Maps JavaScript API. Restringir por referente HTTP del sitio |
| Navegador | `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Identificador del mapa para mostrar marcadores arrastrables |
| Android | `GOOGLE_MAPS_ANDROID_KEY` | Maps SDK for Android. Restringir por paquete y SHA-1 del certificado de cada variante |
| Servidor Next.js | `DELIVERY_GOOGLE_TRAVEL_MODE` | `DRIVE` o `TWO_WHEELER` |
| Servidor Next.js | `DELIVERY_KITCHEN_MAPS_ADDRESS` | Dirección de recogida para Maps si falta el punto de la cocina |

Restringe la clave de servidor a las APIs que usa. Si el alojamiento ofrece una IP fija de salida, agrégala como restricción de aplicación. Si la salida es variable, prepara una salida controlada donde sea posible y aplica cuotas bajas, alertas y rotación de la clave. El navegador y el APK usan credenciales independientes. Consulta las restricciones de uso de Google antes de persistir o redistribuir resultados de geocodificación o rutas. [Buenas prácticas de seguridad para claves](https://developers.google.com/maps/api-security-best-practices)

## Pruebas del piloto

1. Confirma en el panel de tarifas las coordenadas de recogida de la cocina y la configuración de cobertura de cada zona.
2. En un entorno de pruebas habilita Routes API y Geocoding API para la clave de servidor. Para seleccionar ubicaciones desde el navegador, configura una clave restringida a Maps JavaScript API y el identificador del mapa. Configura el SDK de Android con su propia clave si quieres visualizar la ruta dentro de la app.
3. Cotiza una dirección real de prueba y confirma que el pin corresponde a ella. Verifica que una ubicación ambigua, fuera de cobertura o sin respuesta del proveedor conserve el flujo de tarifa manual.
4. Completa una entrega de prueba en Valledupar. Verifica que el conductor pueda abrir el punto de recogida y, al salir, el destino. Contrasta la ruta con una referencia del negocio antes de usar el cálculo como base comercial.
5. Usa `DRIVE` durante la primera verificación. Google incluye Colombia para motos. Antes de activar `TWO_WHEELER`, verifica calles representativas de Valledupar, advertencias del proveedor, disponibilidad y el SKU facturable con tu cuenta.

El cálculo comercial usa distancia de cocina a destino y no solicita polilínea. La navegación solicita polilínea solo si hay ubicación reciente del domiciliario y coordenadas de destino, con dos consultas por minuto y repartidor como máximo. El cálculo tiene un límite de tiempo y un reintento ante fallos transitorios. Un enlace a Google Maps cubre la navegación cuando solo hay dirección o cuando no hay ruta disponible.

[Routes API](https://developers.google.com/maps/documentation/routes/compute_route_directions) · [Geocoding API](https://developers.google.com/maps/documentation/geocoding/guides-v3/requests-geocoding) · [Cobertura para motocicleta](https://developers.google.com/maps/documentation/routes/coverage) · [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)

La prueba real en Valledupar y la validación de facturación quedan pendientes de la cuenta de pruebas.
