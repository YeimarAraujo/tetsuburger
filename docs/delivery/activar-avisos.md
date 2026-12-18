# Activar avisos de Tetsu Delivery

## Vercel

1. Abre el proyecto que publica tetsuburger.vercel.app. En Settings → Environment Variables elige Production.
2. En el equipo de configuración, abre .env.push.local. Contiene secretos. No lo subas a Git, no adjuntes capturas y no lo envíes por chat.
3. Importa el archivo como variables de entorno o copia cada línea por separado. Para cada línea, usa el texto anterior al primer signo igual como nombre y el resto como valor. Conserva los caracteres literales de salto de línea de FIREBASE_PRIVATE_KEY. Si una variable ya existe, edita la entrada de Production. No borres las variables de Supabase.
4. Comprueba estos siete nombres.

| Nombre | Función |
| --- | --- |
| FIREBASE_PROJECT_ID | Proyecto tetsuburger-8ab41 |
| FIREBASE_CLIENT_EMAIL | Correo de la cuenta de servicio |
| FIREBASE_PRIVATE_KEY | Firma del servidor. Marca como sensible |
| NEXT_PUBLIC_DELIVERY_VAPID_KEY | Clave pública de la PWA |
| DELIVERY_VAPID_PRIVATE_KEY | Firma de Web Push. Marca como sensible |
| DELIVERY_VAPID_SUBJECT | URL de contacto |
| DELIVERY_PUSH_WORKER_SECRET | Clave compartida con Supabase Vault. Marca como sensible |

5. Guarda y despliega la versión del código que incluye 0065_delivery_push_ops.sql. Repetir un despliegue antiguo solo incorpora las variables al código anterior. Comprueba que el dominio de producción sirve el nuevo código. La migración 0065 ya fue aplicada directamente en el Supabase vinculado. Evita ejecutarla de nuevo.
6. Abre Admin → Domiciliarios → Seguimiento. Deben aparecer Firebase, Web Push y Clave de reintentos en Sí. Son verificaciones locales de configuración. La prueba de un dispositivo confirma la recepción.

## Teléfonos

1. En Android instala Tetsu Delivery 1.4.2. Abre Perfil → Activar notificaciones. Concede el permiso del sistema. Si ya fue rechazado, revisa los ajustes de la aplicación y el canal de actualizaciones de domicilio.
2. En iPhone abre https://tetsuburger.vercel.app/reparto desde Safari, agrégala a inicio y ábrela desde el icono. Inicia sesión con la cuenta del domi. En Perfil activa los avisos. Si cambió la clave pública, vuelve a activar los avisos para registrar la nueva suscripción.
3. En Seguimiento comprueba el nombre del domi y su plataforma. Un registro puede quedar obsoleto si el usuario bloquea los avisos desde el sistema operativo.

## Ensayo antes de activar

1. En Pedidos inicia la prueba compartida. El domi debe estar fuera del turno real. En Perfil abre la prueba, ingresa el código y permite avisos. Haz una sesión por plataforma si reutilizas la misma cuenta.
2. Envía un aviso de prueba, crea un pedido de ensayo y asígnalo. Repite con la app visible, minimizada y con el teléfono bloqueado. En Android evita la detención forzada.
3. Verifica que el aviso llega una sola vez, ábrelo y comprueba que entra al ensayo correcto. Confirma recepción, aceptación, salida y entrega en el panel. Finaliza el ensayo para borrar sus datos.
4. En Domiciliarios → Seguimiento → Servicios de la app habilita Avisos de pedidos · Android y web. En la siguiente asignación real verifica el resultado por dispositivo en Pedidos.

## Interpretación y recuperación

- Proveedor aceptó indica que Firebase o Web Push admitieron la solicitud. La recepción del pedido en la app también puede ocurrir por sincronización en vivo.
- Un teléfono sin registro debe activar los avisos desde Perfil. Si el registro caducó, repite la activación.
- Reintentar aviso se ofrece para dispositivos sin un envío aceptado ni un intento pendiente, mientras la asignación siga vigente y sin aceptar. Tras un fallo reciente espera 30 segundos.
- Supabase revisa cada minuto la cola y llama al servidor solo si hay trabajo pendiente. El límite automático es cinco intentos, con caducidad de cinco minutos. Para investigar reintentos revisa el trabajo tetsu-delivery-push y los registros de POST /api/v1/internal/delivery/push. Un 403 requiere comprobar que DELIVERY_PUSH_WORKER_SECRET coincide con tetsu_delivery_worker en Vault.
- Para pausar los avisos reales usa Servicios de la app. Las pruebas aisladas pueden funcionar con el envío real pausado.
