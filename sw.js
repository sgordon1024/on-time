// On Time service worker: works offline, keeps data fresh, shows pings.
const CACHE = 'ontime-v6';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'score.js', 'charts.js', 'icons.js', 'badges.js', 'vendor/lottie_light.min.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never installs old files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/data/vault.json')) {
    // Network first, so the newest cards always show. Cached copy when offline.
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
    return;
  }
  // App files: answer from cache, refresh in the background.
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});

// Reminders (kind 'reminder') put a 1 on the app icon. When a card goes in (kind 'celebration'),
// the reminders for it are cleared from the phone and so is the icon badge.
self.addEventListener('push', (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    if (msg.kind === 'celebration') { await clearReminders(); await setBadge(0); }
    if (msg.kind === 'reminder') await setBadge(1);
    await self.registration.showNotification(msg.title || 'On Time', {
      body: msg.body || 'Open On Time to see what changed.',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: msg.tag || 'ontime',
      data: { url: msg.url || './', kind: msg.kind || 'note' },
    });
  })());
});

async function clearReminders() {
  try {
    for (const n of await self.registration.getNotifications()) if ((n.tag || '').startsWith('due-')) n.close();
  } catch { /* not supported here */ }
}

async function setBadge(n) {
  try {
    if (n) await self.navigator.setAppBadge?.(n);
    else await self.navigator.clearAppBadge?.();
  } catch { /* not supported here */ }
}

// A tap opens the app at the place the ping points to (a reminder opens the Submit button).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data && e.notification.data.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
        c.postMessage({ type: 'open', url: target });
        return c.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
