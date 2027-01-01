// Keeps the app usable offline and shows reminders, even when OnTime is closed.
const CACHE = 'ontime-__CACHE__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // github.io is shared by all of an owner's sites, so only touch caches that are ours.
    for (const k of await caches.keys()) if (k.startsWith('ontime-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    // Newest version when online, the saved one when not.
    e.respondWith(fetch(e.request).catch(() => caches.match('./')));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});

self.addEventListener('push', (e) => {
  let d = { title: 'OnTime', body: 'You have a reminder.', taskId: '' };
  try { d = { ...d, ...e.data.json() }; } catch { /* keep the fallback; every push must show something */ }
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, tag: d.taskId || 'test', renotify: true, icon: 'icon-192.png', badge: 'badge-96.png', data: { taskId: d.taskId },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.taskId;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = open.find((c) => c.url.startsWith(self.registration.scope));
    if (mine) { mine.postMessage({ openTask: id }); return mine.focus(); }
    return self.clients.openWindow(self.registration.scope + (id ? '#/task/' + encodeURIComponent(id) : ''));
  })());
});
