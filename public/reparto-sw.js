// No almacenar sesiones, respuestas de la API ni datos de pedidos.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (
    request.mode !== "navigate" ||
    new URL(request.url).pathname !== "/reparto"
  )
    return;
  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tetsu Delivery</title><body style="font:18px system-ui;padding:10%;background:#fffaf4"><h1>Sin conexión</h1><p>Conéctate a internet para consultar tu turno.</p><a href="/reparto">Reintentar</a></body></html>',
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          },
        ),
    ),
  );
});

self.addEventListener("push", (e) =>
  e.waitUntil(
    (async () => {
      const { id, event, body, lab } = e.data.json();
      if (!/^[a-f0-9-]{36}$/.test(id)) return;
      const windows = await self.clients.matchAll({ type: "window" });
      const visible = windows.find((w) => w.visibilityState === "visible");
      if (visible)
        visible.postMessage(lab ? { lab, notice: id } : { refresh: true });
      await self.registration.showNotification("Tetsu Delivery", {
        body,
        silent: !!visible,
        tag: id + ":" + event,
        renotify: false,
        data: { id, event, lab },
      });
    })(),
  ),
);
self.addEventListener("notificationclick", (e) =>
  e.waitUntil(
    (async () => {
      const { id, event, lab } = e.notification.data;
      e.notification.close();
      const target = event === "ASSIGNED" || event === "READY" ? id : "";
      const [client] = await self.clients.matchAll({ type: "window" });
      if (client) {
        await client.focus();
        client.postMessage(
          lab ? { lab, notice: id, open: true } : { delivery: target },
        );
        return;
      }
      await self.clients.openWindow(
        "/reparto#" + (lab ? "lab-" + lab + "-" + id : target),
      );
    })(),
  ),
);
