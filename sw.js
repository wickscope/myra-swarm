// WickScope NQ service worker v28. Network-first for everything on this origin (revalidates with the server, so a stale HTTP cache can
// never pair an old script with a new page), cache only as an offline fallback. Live data (Supabase) is never touched.
// skipWaiting + clients.claim, and when it replaces an older worker it reloads the open pages once so nobody is left on a mixed build.
const C = 'myra-live-v28';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const ks = await caches.keys(); const upgraded = ks.some((k) => k !== C && k.indexOf('myra-live-') === 0);
    await Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)));
    await self.clients.claim();
    if (upgraded) { const cs = await self.clients.matchAll({ type: 'window' }); cs.forEach((c) => { try { c.navigate(c.url); } catch (err) {} }); }
  })());
});
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  e.respondWith(fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(C).then((c) => c.put(r, cp)).catch(() => {}); } return res; })
    .catch(() => caches.match(r).then((m) => m || caches.match('./index.html'))));
});
