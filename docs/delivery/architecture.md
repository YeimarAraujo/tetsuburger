# Arquitectura

```mermaid
flowchart LR
  Web[Checkout web] --> API[Next.js]
  Staff[Panel de pedidos] --> API
  App[Flutter Android] --> API
  API --> DB[(Supabase)]
  API --> Maps[Google Routes]
  DB --> Outbox[Cola de notificaciones]
  Outbox --> FCM[Firebase Cloud Messaging]
  DB -->|Realtime de órdenes| Staff
```

La API autentica al repartidor con Supabase Auth y comprueba su vínculo activo con el directorio. La base bloquea el pedido antes de cambiar el trabajo logístico. Las rutas y avisos complementan las consultas del estado persistido.
