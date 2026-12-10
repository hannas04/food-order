/* food-sw.js — lets the guest food page open with NO internet and load faster under heavy traffic.
   Upload it in the SAME folder as the food page index.html (needs https).
   - The page: network first (3.5 s), then the saved copy.
   - Fonts, scripts, food photos: saved copy first, refreshed quietly in the background.
   - Supabase data calls (menu, table, orders, status) are NEVER cached or touched. */
const CACHE = 'food-sw-v1';
const MAX_ENTRIES = 160;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(['./', 'index.html'].map(u => c.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('food-sw-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const isApi = u => /\.supabase\.(co|in)$/.test(u.hostname) && !u.pathname.startsWith('/storage/v1/object/public/');
const good = r => r && (r.ok || r.type === 'opaque');

async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_ENTRIES) for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) await cache.delete(k);
}
async function pageFirstNetwork(req) {
  const cache = await caches.open(CACHE);
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3500);
    const res = await fetch(req, { signal: ctl.signal });
    clearTimeout(t);
    if (good(res)) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req, { ignoreSearch: true })) ||
      (await cache.match(self.registration.scope, { ignoreSearch: true })) ||
      (await cache.match(self.registration.scope + 'index.html', { ignoreSearch: true })) ||
      Response.error();
  }
}
async function savedFirst(e, req) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req);
  const fresh = fetch(req).then(async res => { if (good(res)) { await cache.put(req, res.clone()); trim(cache); } return res; }).catch(() => null);
  if (saved) { e.waitUntil(fresh); return saved; }
  return (await fresh) || Response.error();
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol) || isApi(url)) return;
  e.respondWith(req.mode === 'navigate' ? pageFirstNetwork(req) : savedFirst(e, req));
});