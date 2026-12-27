// WTF service worker: Web Push only (owner lock-screen order alerts).
// Deliberately NO fetch caching — a stale cached build already bit us
// once on Azure; the network always wins here.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "New order — WTF";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "A new order just came in.",
      icon: "/pwa-icon?size=192",
      badge: "/pwa-icon?size=192",
      tag: payload.tag || "wtf-order",
      renotify: true,
      data: { url: payload.url || "/owner/orders" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/owner/orders";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            client.navigate(target);
            return client.focus();
          }
        }
        return self.clients.openWindow(target);
      })
  );
});
