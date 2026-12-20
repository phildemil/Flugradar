// Bandplan – Service Worker nur für Benachrichtigungen (Android zeigt Meldungen von Webseiten nur über einen Service Worker).
// Kein Zwischenspeichern von Seiten oder Daten.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if (c.url.startsWith(self.registration.scope)) { await c.focus(); return; }
    await self.clients.openWindow(self.registration.scope);
  })());
});
