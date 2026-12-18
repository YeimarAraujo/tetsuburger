# Tetsu Delivery 1.4 · Ensayo multidispositivo

## Preparación

La migración 0064_dispatch_lab.sql ya está instalada en el Supabase vinculado. No ejecutarla otra vez. Publica la web y la API antes de utilizar la APK. Usa HTTPS en todos los dispositivos. El modo local sigue en memoria. El modo multidispositivo guarda temporalmente sus propios pedidos y participantes en dispatch_labs. Las coordenadas se reemplazan en dispatch_lab_positions y las señales privadas se publican en dispatch_lab_signals. No hay referencias a tablas de ventas, caja, producción o inventario. Los productos se consultan para copiar el nombre y el precio del ensayo. La cuenta de cada domi y el registro de dispositivos para notificaciones son los existentes.

La sesión dura 60 minutos. Se puede recuperar desde el panel del mismo operador. Al vencer se rechaza el acceso y el trabajo programado tetsu-dispatch-lab-expire borra las sesiones vencidas cada minuto. Finalizar y borrar elimina la sesión y sus datos asociados de inmediato. Volver a la prueba local deja la sesión compartida disponible hasta finalizar o vencer. Los archivos PNG descargados, las notificaciones ya entregadas, los registros del proveedor y los respaldos externos tienen su propio ciclo de vida.

## Configurar Firebase para Android

1. Abre [Firebase Console](https://console.firebase.google.com/) y crea un proyecto o usa uno propio. Para FCM no necesitas activar Google Maps. Agrega una app Android con **com.tetsuburger.delivery** y descarga google-services.json. [Guía oficial de registro](https://firebase.google.com/docs/android/setup).
2. Guarda ese archivo de configuración de Android en **C:\Programacion\tetsuburger\tetsu_delivery\android\app\google-services.json**. El proyecto lo excluye de Git. Este archivo identifica la aplicación. No pongas aquí una clave privada de servicio.
3. En la configuración del proyecto, comprueba que esté habilitada Firebase Cloud Messaging API (HTTP v1). Usa una cuenta de servicio del mismo proyecto con permisos para enviar mensajes FCM. Si necesitas una clave para Vercel, genérala y guárdala fuera del repositorio, de la aplicación y del chat. [Autorización de mensajes HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api).
4. En el proyecto de Vercel abre Settings → Environment Variables. Introduce los valores sin comillas exteriores en el entorno de despliegue correspondiente.

| Nombre en servidor | Campo del JSON privado |
| --- | --- |
| FIREBASE_PROJECT_ID | project_id |
| FIREBASE_CLIENT_EMAIL | client_email |
| FIREBASE_PRIVATE_KEY | private_key, conservando BEGIN y END y los saltos de línea |

Marca la clave privada como sensible. No uses prefijo NEXT_PUBLIC para estos valores. Vuelve a desplegar la web después de configurarlos. El envío de ensayo es directo, dirigido al dispositivo vinculado en la sesión y separado de la cola real. No tienes que activar avisos de producción para ensayar. Para la cola real consulta implementation-1.3.md.

5. En PowerShell, desde la raíz del proyecto, compila otra vez con la configuración Android. Se necesita el entorno Flutter y la firma privada ya configurados en este equipo.

```powershell
Set-Location C:\Programacion\tetsuburger
.\tetsu_delivery\build-firebase.ps1
```

El script lee únicamente el JSON de la app Android. Pasa al compilador y a Gradle los cuatro identificadores públicos de Firebase y conserva el perfil local de Supabase. Instala el APK resultante desde tetsu_delivery/build/app/outputs/flutter-apk/app-release.apk. Abre la app, inicia sesión y habilita **Perfil → Activar notificaciones** antes de ingresar a la prueba. Si los avisos están bloqueados, revisa los permisos de Android y el canal de Tetsu Delivery. Una aplicación que se ha detenido de forma forzada requiere volver a abrirse. [Recepción de FCM en Flutter](https://firebase.google.com/docs/cloud-messaging/flutter/receive).

## iPhone

La PWA instalada desde Safari en /reparto usa Web Push. Requiere NEXT_PUBLIC_DELIVERY_VAPID_KEY, DELIVERY_VAPID_PRIVATE_KEY y DELIVERY_VAPID_SUBJECT en el servidor. Genera un único par VAPID en un entorno privado y usa un contacto mailto para el asunto. Despliega de nuevo y habilita avisos desde Perfil. El GPS web se transmite con la aplicación visible. Usa el código de seis dígitos o una foto del QR.

## Prueba piloto

- Admin → Pedidos → Modo prueba → Prueba multidispositivo → Crear sesión de 1 hora.
- Comparte el enlace privado solo con las personas de confianza. Cualquiera con ese enlace puede crear y cancelar pedidos ficticios de esa sesión. Usa ubicaciones de prueba y evita datos personales. El enlace del cliente abre /ensayo. El cliente puede elegir un producto y cantidad por pedido y fijar un destino en el mapa.
- En el móvil, termina cualquier entrega real y detén su GPS antes de entrar. Desde Perfil → Modo prueba ingresa el código o lee el QR con la APK. Cada domi debe utilizar su propia cuenta. La sesión utiliza un dispositivo de avisos por domi.
- Comprueba sonido, conexión y ubicación con permiso del domi. Envía un push de prueba. El proveedor puede aceptar el envío sin que el usuario haya abierto la notificación. El acuse llega al procesar el aviso en primer plano o al tocarlo si estaba en segundo plano. La prueba de sonido requiere confirmación del operador.
- Confirma el pedido, imprime la comanda de ensayo, marca preparar y listo. Dos domis pueden competir por un pedido listo. También puedes asignarlo directamente. Reasigna o libera antes de iniciar la entrega y verifica que el domi anterior deje de verlo. Prueba una cancelación. El panel mantiene los últimos 200 eventos.
- Acepta, pulsa Salir en ruta y activa el GPS. Usa Probar recorrido. Se envían coordenadas al proveedor de rutas configurado. Se recomienda GEOAPIFY_API_KEY o un OSRM_BASE_URL propio. Sin ellos se usa el servidor público de demostración de OSRM. El cálculo de rutas, las funciones, la base de datos y Realtime pueden consumir cuotas.
- Desactiva internet, vuelve a conectarte y comprueba que reaparezca el estado vigente. Si una acción quedó sin confirmar, consulta el estado antes de repetirla. Marca Pedido entregado. Finaliza desde el panel y comprueba que el código caduque.
- El ensayo compartido valida el despacho. El modo local conserva el editor completo de recetas y el cálculo de impacto por insumo. El historial de prueba y el GPS de ensayo no se trasladan a la operación real.
