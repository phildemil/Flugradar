// Bandplan – Service Worker nur für Meldungen: nimmt sie vom Server an, auch wenn Bandplan zu ist, und öffnet beim Antippen die App.
// Kein Zwischenspeichern von Seiten oder Daten.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch (x) { /* ohne Inhalt: nur der Name */ }
  e.waitUntil(self.registration.showNotification(m.t || 'Bandplan', { body: m.b || '', tag: m.g || 'bandplan', renotify: true, vibrate: [300, 120, 300], lang: 'de', data: { u: m.u === 'gelb/' ? m.u : '' }, icon: 'symbol.png', badge: 'symbol-klein.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const ziel = self.registration.scope + ((e.notification.data || {}).u || ''), da = all.filter(c => c.url.startsWith(self.registration.scope)), c = da.find(c => c.url.split(/[?#]/)[0] === ziel) || da[0];
    if (c) { await c.focus(); return; }
    await self.clients.openWindow(ziel);
  })());
});
