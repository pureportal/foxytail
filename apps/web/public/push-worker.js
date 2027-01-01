function pathOf({ kind, movieId, seriesId }) {
  if (kind === "sign_in_ending") return "/settings/ai";
  if (movieId) return `/movies/${movieId}`;
  return seriesId ? `/series/${seriesId}` : "/requests";
}

self.addEventListener("push", (event) => {
  if (!event.data) return;
  const notification = event.data.json();
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.text,
      tag: notification.id,
      icon: "/brand/icon-192.png",
      data: { path: pathOf(notification) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { path } = event.notification.data;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async ([open]) => {
      if (!open) return self.clients.openWindow(path);
      open.postMessage({ type: "open", path });
      return open.focus();
    }),
  );
});
