# Pendientes de validación

- La prueba aislada usa una configuración mínima de Auth y Storage. Las sesiones de Supabase, Android físico, Google Routes y recepción real de FCM requieren un entorno configurado.
- Se requiere una prueba de concurrencia con conexiones independientes en PostgreSQL.
- El cierre móvil de efectivo y mixto se realiza a través del operador para confirmar los importes reales.
- Las cuentas de reparto se crean en Supabase Auth y se vinculan desde el directorio.
- Los pedidos manuales y de WhatsApp continúan con dirección escrita y valor acordado. La selección de coordenadas está disponible en el checkout web.
- La diferencia del proveedor externo es informativa. El pago al proveedor queda pendiente de integración con el libro de caja.
- `npm audit --omit=dev` identificó avisos moderados en Next.js 16.4.2. La revisión de versión y su regresión siguen pendientes antes de publicar. [Aviso del mantenedor](https://github.com/advisories/GHSA-mfr8-8qww-v76h)
