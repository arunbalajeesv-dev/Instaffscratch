/* Shyft On service worker. Keeps the app opening instantly and shows a friendly screen with no signal.
   Pages and prices always come from the network first, so a site update reaches customers straight away. */
const VERSION = 'shyfton-v1';
const SHELL = ['/app/', '/app/prices.js', '/app/manifest.webmanifest', '/assets/icons/icon-192.png', '/assets/icons/icon-512.png'];

const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shyft On</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#EEEEEE;color:#0E1B33;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px}
.d{width:44px;height:44px;border-radius:11px;background:#2373F4;transform:rotate(45deg);margin:0 auto 28px}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 22px;color:#586277;line-height:1.5}
button{font:inherit;font-weight:700;background:#2373F4;color:#fff;border:0;border-radius:14px;padding:14px 26px}</style></head>
<body><div><div class="d"></div><h1>You are offline</h1><p>Shyft On needs an internet connection to book a fixer.<br>Check your signal and try again.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const networkFirst = async req => {
  try {
    const res = await fetch(req);
    if (res && res.ok) { const c = await caches.open(VERSION); c.put(req, res.clone()); }
    return res;
  } catch (err) {
    const hit = await caches.match(req, {ignoreSearch: true});
    if (hit) return hit;
    if (req.mode === 'navigate') return new Response(OFFLINE, {headers: {'Content-Type': 'text/html; charset=utf-8'}});
    throw err;
  }
};
const staleWhileRevalidate = async req => {
  const c = await caches.open(VERSION), hit = await c.match(req);
  const fresh = fetch(req).then(res => { if (res && res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || fresh;
};

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;       // never touch other sites (database, analytics, maps)
  if (url.pathname.startsWith('/api/')) return;                              // live data is never cached
  if (req.mode === 'navigate' && url.pathname.startsWith('/app')) return e.respondWith(networkFirst(req));
  if (url.pathname === '/app/prices.js') return e.respondWith(networkFirst(req));   // prices must be current
  if (url.pathname.startsWith('/assets/') || url.pathname === '/app/manifest.webmanifest') return e.respondWith(staleWhileRevalidate(req));
});
