// No almacenar sesiones, respuestas de la API ni datos de pedidos.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || new URL(request.url).pathname !== "/reparto") return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tetsu Delivery</title><body style="font:18px system-ui;padding:10%;background:#fffaf4"><h1>Sin conexión</h1><p>Conéctate a internet para consultar tu turno.</p><a href="/reparto">Reintentar</a></body></html>',
    {headers: {"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}}
  )));
});
