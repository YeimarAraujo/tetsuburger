# Tetsu Burger · Auditoría inicial local

## Resultado ejecutivo

Priorizar la coherencia del cobro y del cierre antes de ampliar el panel. El sistema ya calcula precios en servidor, conserva el detalle de los productos vendidos, administra inventario y separa efectivo y transferencia. La revisión encontró diferencias entre lo que muestra el checkout, lo que persiste el pedido y lo que un cierre puede reconocer como venta.

## Hallazgos y criterios de aceptación

| Prioridad | Evidencia actual | Cambio propuesto | Prueba de aceptación |
|---|---|---|---|
| P1 | En checkout, activar domicilio a convenir deja el cargo en cero. En placeOrder el servidor usa la tarifa general si no hay promoción. | Compartir la decisión sobre el cargo entre checkout, pedido y mensaje de WhatsApp. Guardar si falta acordarlo. | Con tarifa general de $6.000 y modalidad a convenir, las tres superficies muestran el mismo compromiso de cobro. |
| P1 | Una promoción puede dejar el cargo al cliente en cero. La migración 0042 copia ese cargo a la tarifa del repartidor. | Mantener por pedido el cargo al cliente, la remuneración del repartidor y quién financia la diferencia. | Una hamburguesa de $30.000 con envío gratis y repartidor a $7.000 produce una venta de $30.000, un cargo de envío al cliente de $0 y una obligación de $7.000. |
| P1 | Cierres agrupa las ventas por creación y exige estado entregado al cerrar. Reparto agrupa por entrega. | Definir el corte operativo para ventas, caja y reparto y usar intervalos de fecha con fin exclusivo. | Crear un pedido a las 23:55, cerrar, entregar a las 00:10 y confirmar que aparece en ventas y reparto exactamente una vez. |
| P1 | fetchExpenses usa una segunda consulta de compatibilidad. Si las dos fallan, devuelve una lista vacía, que el cierre puede interpretar como gasto cero. | Propagar el error y permitir reintentar antes de congelar cifras. | Una falla de lectura de gastos impide guardar el cierre. Un día realmente sin gastos sí se cierra. |
| P1 | persistOrder guarda cabecera, líneas y adicionales en llamadas separadas. Ante un error intenta borrar la cabecera. No se observó una clave de reintento en este flujo. | Una transacción para el pedido completo y un identificador estable por intento de compra. | Al perder la respuesta y volver a confirmar, el cliente recupera el mismo pedido. Un fallo intermedio deja cero pedidos parciales. |
| P2 | Si falla la lectura de horarios, placeOrder puede omitir su validación. | Mostrar un error recuperable cuando no se pueda verificar la apertura. | Distinguir el negocio abierto de una lectura fallida en una prueba controlada. |
| P2 | La verificación estática cubre 36 tablas. El script de comprobación anónima acepta errores de consulta genéricos como acceso denegado. | Hacer fallar la prueba cuando falla la conexión y verificar accesos esperados para cada rol. | Un servicio caído no puede producir un resultado de permisos satisfactorio. |

Los riesgos de duplicación y de cierre incompleto se identificaron por lectura del código. Esta fase no demostró pérdidas ni duplicados en datos del negocio.

## Línea base técnica

- Next.js 16.4.2, React 19.2.8, TypeScript, Supabase, Zustand y Vitest.
- 64 pruebas pasaron en 11 archivos. TypeScript pasó. ESLint terminó con cinco advertencias por importaciones sin uso.
- La compilación de producción no quedó verificada. El primer intento falló al descargar fuentes de Google. Con red habilitada, Turbopack falló al iniciar el proceso que transforma CSS en este entorno. La herramienta también emitió una advertencia de seguridad de versión pendiente de contrastar con el aviso oficial aplicable.
- Base PostgreSQL aislada con datos sintéticos. Para reconstruir el historial se sustituyó en memoria el cast inválido de la migración 0029. La prueba confirmó la visibilidad de las liquidaciones para administrador y operador, su ocultación para un usuario sin perfil y la distinción de permisos de administrador. Alcance limitado al módulo probado.

## Conciliación de la jornada sintética

| Pedido | Productos | Domicilio | Ya cobrado por el repartidor | Pendiente al repartidor |
|---|---:|---:|---:|---:|
| Efectivo | $25.000 | $6.000 | $6.000 | $0 |
| Transferencia | $25.000 | $7.000 | $0 | $7.000 |
| Mixto | $25.000 | $7.000 | $2.000 | $5.000 |
| Gratis con tarifa registrada en cero | $25.000 | $0 | $0 | $0 |
| **Total** | **$100.000** | **$20.000** | **$8.000** | **$12.000** |

Se verificaron $25.000 pendientes de rendición, el pago de $12.000, el registro de esa rendición y la recreación del cierre. La suma neta de los movimientos vinculados quedó en $100.000. El caso gratis prueba la regla vigente de tarifa cero. El subsidio de un domicilio con remuneración positiva sigue pendiente.

## Comparación visual y operativa

| Superficie | Lo observado | Diseño propuesto | Medida |
|---|---|---|---|
| Menú móvil | A 390 × 844, encabezado, mascota, redes y promociones ocupan unos 430 px antes del buscador. La primera ficha comienza alrededor de los 686 px. El botón flotante de WhatsApp se cruza con la acción de esa ficha en la captura. | Conservar naranja, mascota y fotografía. Reducir el alto del bloque inicial en móvil, trasladar redes al pie y dar espacio al botón flotante. | Primera ficha con precio y acción completos en la primera pantalla, también con el local abierto. |
| Menú en escritorio | Categorías y destacados presentes. La captura se tomó con el negocio cerrado. | Mantener el espacio de marca y facilitar el salto al menú. | Comparar distancia al primer producto y uso de categorías con las mismas condiciones de apertura. |
| Checkout | El navegador mostró el estado de carrito vacío. El formulario con productos se revisó en código. | Mostrar productos, envío conocido o por definir y monto confirmado en un único resumen. | Probar recogida, domicilio fijo, a convenir y promoción en un carrito lleno. |
| Despacho | La ruta protegida redirigió al login. Se revisó el componente del tablero en código. | En cada tarjeta dar prioridad a número de pedido, estado, domiciliario y siguiente acción. En la entrega destacar cuánto se quedó y cuánto debe rendir. | Validar con una sesión de operador y una jornada de prueba. |

Capturas de Chrome del servicio local: [menú móvil](menu-movil.png), [menú escritorio](menu-escritorio.png), [checkout vacío](checkout-movil.png) y [acceso administrativo](acceso-admin.png). La compra en navegador, el tablero autenticado y el despacho de punta a punta siguen sin verificar.

## Orden de intervención

1. Resolver los tres escenarios de domicilio y verificar el corte de caja. Acordar la tarifa del repartidor en promociones.
2. Proteger el guardado de pedidos y los cierres ante fallas parciales. Conseguir una compilación reproducible y completar el recorrido con un operador de pruebas.
3. Aplicar los cambios visuales en móvil y medir referencia inicial y resultado. Validar el recorrido desde menú hasta entrega antes de experimentar con promociones.
4. Comparar margen real por producto, merma y tiempos de preparación para orientar combos y compras. Medir conversión y recompra antes de invertir en CRM, IA o expansión.

La fase utilizó el código local y pruebas sintéticas. Las obligaciones específicas de formalización, la demanda real, el retorno de marketing y la viabilidad de una segunda sede requieren evidencia adicional.
