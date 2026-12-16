# Configuración móvil local

## APK de reparto para teléfonos Android

La compilación de reparto conecta con el servidor HTTPS de Tetsu Burger. La navegación externa con [Waze](https://developers.google.com/waze/deeplinks) y [Google Maps URLs](https://developers.google.com/maps/documentation/urls/quick-reference) está disponible sin claves de mapas. El selector Android emplea el esquema geo. Revisa la dirección de recogida en la configuración si cambia la sede.

Desde la carpeta tetsu_delivery, con las dependencias y el archivo de configuración local de Supabase de producción preparados, ejecuta lo siguiente.

```powershell
flutter build apk --release --no-pub --dart-define-from-file=dart-defines.local.json --dart-define=APP_ENV=production --dart-define=TETSU_API_BASE_URL=https://tetsuburger.vercel.app
```

Usa únicamente una clave publicable de Supabase. Guarda una copia privada y cifrada de android/key.properties y del archivo de firma indicado allí. Conserva esa firma para todas las actualizaciones y aumenta el código de versión. Distribuye solo el APK firmado.

Mantén DELIVERY_EMBEDDED_MAPS desactivado para la navegación externa. Una futura integración de Google Maps en la pantalla requiere la clave Android, la configuración de rutas del servidor y los puntos de origen y destino. Para explorar mapas internos alternativos revisa las [condiciones y atribuciones de Geoapify](https://www.geoapify.com/get-started-with-maps-api/). Esta versión no envía solicitudes a Geoapify.

Se requiere Flutter 3.44 con Dart 3.12, Android SDK y un emulador o teléfono autorizado. El proyecto admite Android 7 o superior y fija un mínimo de API 24.

```powershell
Set-Location tetsu_delivery
flutter doctor -v
flutter pub get
flutter analyze
flutter test
```

Copia [la plantilla de Flutter](../../tetsu_delivery/dart-defines.example.json) como `dart-defines.local.json` dentro de `tetsu_delivery`. Usa la URL del Supabase de pruebas, su clave publicable o `anon` y el origen de Next en `TETSU_API_BASE_URL`. El emulador Android llega al equipo anfitrión con `10.0.2.2`. La compilación de depuración admite HTTP local para ese host y para localhost. Usa HTTPS para una instalación de prueba remota.

En VS Code, selecciona el emulador Android. Si abres la raíz del repositorio, puedes usar el perfil **Tetsu Delivery · Android local**. El botón **Run** también carga el archivo, tanto desde la raíz como al abrir solo la carpeta `tetsu_delivery`. Detén la sesión de depuración e inicia otra cuando cambie el archivo de configuración. Flutter lee esos valores durante la compilación.

```powershell
flutter run --dart-define-from-file=dart-defines.local.json
```

Vincula un usuario de pruebas autorizado a un domiciliario interno desde la administración local. Prueba el mismo pedido en dos sesiones y comprueba que solo una pueda aceptarlo. En un pedido en camino, restaura la conectividad después de registrar la entrega y comprueba que se sincronice una vez. Los pedidos que requieren recaudo se completan desde la web con el valor real verificado.

Para habilitar Maps, configura `GOOGLE_MAPS_ANDROID_KEY` en el entorno de Gradle, restringe la clave por paquete y SHA del certificado y activa `DELIVERY_EMBEDDED_MAPS`. Para GPS, habilita `DELIVERY_GPS_ENABLED` y concede el permiso solicitado. Para notificaciones, configura el proveedor de servidor y pasa los cuatro valores Firebase del cliente tanto en los Dart defines como en el entorno de Gradle para el arranque nativo de Firebase en segundo plano. La app usa el canal Android `delivery_updates`.

Las pruebas en Android deben cubrir servicio al bloquear, minimizar, abrir Maps y perder internet. La firma para distribución requiere una clave gestionada por el negocio. El proyecto no contiene un almacén de claves de distribución.

La suite local incluye siete pruebas sobre privacidad de la oferta y el historial, formulario de acceso, presentación de tarifas, lectura de rutas y conservación de la entrega pendiente tras una falla de red.

`flutter build apk --debug --no-pub` generó el APK local con el nombre de paquete `com.tetsuburger.delivery` y arquitecturas `arm64-v8a`, `armeabi-v7a` y `x86_64`. La compilación se verificó con la integración de Firebase y Maps desactivada. El flujo operativo en un dispositivo requiere definir el backend de pruebas y la cuenta del domiciliario.
