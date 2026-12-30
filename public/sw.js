// Clocked service worker: shows notifications, reports when they arrive and opens the right screen when tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : "" }; }
  const title = data.title || "Sarge";
  const options = {
    body: data.body || "Clock in.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: data.id || "sarge",
    data: { id: data.id || null, url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/home" },
  };
  const report = data.id
    ? fetch("/api/received", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: data.id }) }).catch(() => {})
    : Promise.resolve();
  event.waitUntil(Promise.all([self.registration.showNotification(title, options), report]));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      const url = (event.notification.data && event.notification.data.url) || "/home";
      for (const client of list) if ("focus" in client) { if ("navigate" in client) client.navigate(url).catch(() => {}); return client.focus(); }
      return self.clients.openWindow(url);
    }),
  );
});
