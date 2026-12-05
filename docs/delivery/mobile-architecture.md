# Arquitectura móvil

`tetsu_delivery/` es un proyecto Flutter independiente con identificador Android `com.tetsuburger.delivery`. La identidad corresponde al manifiesto y a Gradle. La disponibilidad del identificador en una cuenta de Google Play o Firebase requiere acceso a la cuenta propietaria.

```mermaid
flowchart LR
  UI["Turno, pedido, historial y perfil"]
  RP["Riverpod y estado de pantalla"]
  Auth["Supabase Auth"]
  Store["Android Keystore"]
  API["API v1 de Tetsu Delivery"]
  Loc["GPS del dispositivo"]
  FCM["Firebase Cloud Messaging"]
  UI --> RP
  RP --> Auth
  Auth --> Store
  RP --> API
  RP --> Store
  Loc --> API
  FCM --> RP
```

El panel refresca al abrirse, cada 20 segundos mientras está visible y al recibir o abrir una notificación. Las operaciones usan la versión que vio el domiciliario. El servidor decide quién obtiene el pedido y cuándo el cierre se confirma. El historial y las ofertas descartan campos personales incluso si el servidor los envía.

La intención de entrega conserva únicamente el ID y la versión, cifrados y asociados a la cuenta. Se reintenta al volver al turno. Los errores definitivos se muestran al domiciliario. Las direcciones y los teléfonos se mantienen en memoria durante la sesión y no forman parte de esa cola.

El GPS empieza por acción del domiciliario sobre su entrega activa y usa la notificación persistente del servicio Android. El intervalo de envío objetivo es de siete segundos en movimiento y 25 segundos en reposo. La app detiene el servicio al detectar una reasignación, al cerrar sesión o al completar, y deja la última señal visible durante el seguimiento. Android puede suspenderlo por permisos, ahorro de batería o cierre forzado.

Las notificaciones llevan un identificador de evento y de entrega. Sus disparadores actualizan el turno desde el servidor. El mapa interno se activa con una clave Android autorizada y restringida. La navegación externa está disponible si el servidor devuelve un enlace de Maps o existe la dirección de un pedido en camino.
