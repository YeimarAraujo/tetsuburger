// public/reparto-sw.js
// No almacenar sesiones, respuestas de la API ni datos de pedidos.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
      // Formato real del servidor: JSON { id, event, body, lab? }.
      // Si llega texto plano (p. ej. el botón "Push" de DevTools) se muestra como prueba.
      let data;
      try {
        data = e.data.json();
      } catch {
        data = { test: true, body: e.data ? e.data.text() : "Aviso de prueba" };
      }
      const { id, event, body, lab, test } = data;
      if (!test && !/^[a-f0-9-]{36}$/.test(id)) return;

      const windows = await self.clients.matchAll({ type: "window" });
      const visible = windows.find((w) => w.visibilityState === "visible");
      if (visible && !test)
        visible.postMessage(lab ? { lab, notice: id } : { refresh: true });

      await self.registration.showNotification("Tetsu Delivery", {
        body,
        icon: "/reparto-180.png",
        badge: "/reparto-180.png",
        // Con la app a la vista suena la propia página; en segundo plano suena el sistema.
        ...(visible && !test
          ? { silent: true }
          : { vibrate: [250, 120, 250, 120, 400] }),
        requireInteraction: !visible,
        tag: test ? "prueba" : id + ":" + event,
        renotify: !!test,
        data: { id, event, lab },
      });
    })(),
  ),
);

self.addEventListener("notificationclick", (e) =>
  e.waitUntil(
    (async () => {
      const { id, event, lab } = e.notification.data || {};
      e.notification.close();
      if (!id) {
        // Aviso de prueba: solo abre la app.
        const [c] = await self.clients.matchAll({ type: "window" });
        if (c) await c.focus();
        else await self.clients.openWindow("/reparto");
        return;
      }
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
