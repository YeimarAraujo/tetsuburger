# Notificaciones de reparto

Supabase guarda los dispositivos Android y una fila de outbox por dispositivo. Los cambios de pedido y asignación encolan, dentro de la transacción, ofertas, asignaciones, pedidos listos, cancelaciones y reasignaciones. Una oferta llega a cuentas de reparto activas y disponibles con un dispositivo registrado. El mensaje incluye el ID del evento y el ID de la entrega. Su texto visible solo describe el cambio operativo.

## Configuración del entorno de pruebas

1. Aplica las migraciones hasta `0050` a una base de pruebas. Usa credenciales de pruebas independientes.
2. Configura `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY` en el servidor. Usa una cuenta de servicio dedicada con permiso de envío FCM HTTP v1.
3. Genera `DELIVERY_PUSH_WORKER_SECRET` y programa un proceso autorizado que invoque `POST /api/v1/internal/delivery/push` con `Authorization: Bearer <secreto>`. Una cadencia de un minuto permite probar el flujo. La configuración del programador queda pendiente.
4. Tras preparar Firebase para el APK de pruebas, registra un dispositivo con `POST /api/v1/driver/devices`. Guarda el ID que devuelve el servidor para desvincularlo al cerrar sesión. Cuando cambie el token, registra el nuevo y desvincula el registro anterior. Usa el canal Android `delivery_updates`.
5. Activa `delivery_push_enabled` y `delivery_module_enabled` en el entorno de pruebas y verifica el envío, la apertura de la app y la consulta de la entrega.

Cada invocación toma hasta diez trabajos con `FOR UPDATE SKIP LOCKED` y una reserva de dos minutos. El proceso revisa el estado actual de la oferta o asignación antes de enviar y evita avisos con más de cinco minutos. Los fallos temporales reprograman hasta cinco intentos con espera escalonada. Los tokens marcados `UNREGISTERED` se eliminan. El resultado queda en la outbox siete días y se limpia en llamadas posteriores. Un corte entre el envío y su confirmación puede repetir el mismo `event_id`. El canal Android usa ese identificador como etiqueta para reemplazar la notificación repetida.

Quedan pendientes de prueba con un proyecto real la recepción en primer plano y segundo plano, la renovación de tokens y la apertura después de un cierre del proceso. La app consulta el estado vigente al abrir el aviso.

[Firebase Cloud Messaging HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api)
