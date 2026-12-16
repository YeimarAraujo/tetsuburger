# Tetsu Delivery en iPhone

El proyecto usa iOS 15 o posterior, con identificador `com.tetsuburger.delivery`. La API es la misma del APK de reparto. El acceso a pedidos requiere una cuenta de domiciliario autorizada.

## Compilación en macOS

Instala [Flutter con Xcode y las herramientas de iOS](https://docs.flutter.dev/platform-integration/ios/setup) y CocoaPods. Abre una terminal en `tetsu_delivery`. Exporta `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` del proyecto de Tetsu Burger. Usa la clave publicable que comienza por `sb_publishable_`. Mantén las claves de servicio fuera de cualquier compilación móvil.

```bash
flutter doctor -v
bash tool/build_ios.sh simulator
bash tool/build_ios.sh check
open ios/Runner.xcworkspace
```

En Xcode, selecciona Runner y tu equipo de desarrollo en **Signing & Capabilities**. Comprueba que el identificador esté disponible y que el perfil coincida con el grupo de llavero. Conecta el iPhone, habilita el modo de desarrollador cuando corresponda y consulta su identificador con `flutter devices`.

```bash
bash tool/build_ios.sh device ID_DEL_IPHONE
```

Para [distribuir por TestFlight](https://docs.flutter.dev/deployment/ios), configura la firma de distribución y ejecuta `bash tool/build_ios.sh ipa`. Revisa el archivo de `build/ios/ipa` antes de publicarlo. El script no sube archivos ni publica la aplicación.

## Prueba operativa

1. Inicia sesión con una cuenta de prueba autorizada, cierra y abre la aplicación para comprobar la sesión.
2. Comprueba que las ofertas muestran solo datos de reparto. Usa un pedido de prueba y verifica la recogida y el destino después del despacho.
3. Abre Apple Maps con una dirección que lleve numeral y con un punto geográfico. Verifica también la copia de dirección y la llamada.
4. Confirma el cierre de transferencias y comprueba que los pedidos con efectivo quedan a cargo de caja.
5. Cierra sesión y verifica que no queden datos de la entrega visibles.

La compilación predeterminada usa navegación externa y consulta ofertas en primer plano. La ubicación opcional se limita al uso de la aplicación. El script no activa rastreo, mapas integrados ni notificaciones push de Apple.
