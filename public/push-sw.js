/* Web Push receiver for ぴぴのーと. Imported by the Workbox service worker. */

self.addEventListener('push', (event) => {
  let payload = { title: 'ぴぴのーと', body: '', url: './' };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.title === 'string' && parsed.title) payload.title = parsed.title;
        if (typeof parsed.body === 'string') payload.body = parsed.body;
        if (typeof parsed.url === 'string' && parsed.url) payload.url = parsed.url;
      }
    }
  } catch {
    try {
      const text = event.data ? event.data.text() : '';
      if (text) payload.body = text;
    } catch {
      /* keep the default payload */
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      data: { url: payload.url },
      icon: './icons/icon-192-dark1.png',
      badge: './icons/icon-192-dark1.png',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client && target && target !== './') {
            try {
              await client.navigate(target);
            } catch {
              /* focusing the open notebook is enough */
            }
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
