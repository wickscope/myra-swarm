// App-shell cache only. Live data (Supabase) is never cached.
const C = 'myra-live-v11', SHELL = ['./', './index.html', './style.css', './app.js', './config.js', './vendor/supabase-2.120.0.js', './img/myra-256.png', './img/icon-192.png', './img/grok-bot.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;            // Supabase, fonts: straight to network
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
