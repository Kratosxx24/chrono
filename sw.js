// Keeps a complete copy of Chrono on the device, so it opens instantly and works offline.
//
// There is no version number to bump. Each time the app opens it asks for a check: every file
// is compared with the server and, if anything differs, a whole new copy is saved and the page
// offers a refresh. Copies are swapped all at once, so files from two versions never mix.
//
// Adding a file the app needs? List it here, or it won't work offline.
const FILES = [
  './', 'runs.js', 'app.js', 'styles.css', 'manifest.webmanifest',
  'fonts/inter-latin.woff2', 'fonts/inter-latin-ext.woff2', 'fonts/instrument-serif-latin.woff2',
  'fonts/instrument-serif-latin-ext.woff2', 'fonts/jetbrains-mono-latin.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];
// Each file list gets its own storage. While an update installs, the script it replaces is still
// running and may save a copy of its own; sharing storage would let that wipe out the newer one.
const LIST_ID = FILES.join().split('').reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
const PREFIX = `chrono-app-${LIST_ID}-`, DONE = 'copy-complete';
const url = f => new URL(f, self.registration.scope).href;

// The newest complete copy. One left half-written (tab closed, connection lost) has no marker.
async function current() {
  const names = (await caches.keys()).filter(n => n.startsWith(PREFIX)).sort().reverse();
  for (const n of names) { const c = await caches.open(n); if (await c.match(url(DONE))) return { name: n, cache: c }; }
  return null;
}

async function same(a, b) {
  if (!a) return false;
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map(v => new Uint8Array(v));
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

// Resolves to true if a new copy was saved.
async function refresh() {
  const files = await Promise.all(FILES.map(async f => {
    const res = await fetch(url(f), { cache: 'no-cache' });
    if (!res.ok || res.redirected) throw new Error(`Can't save ${f}`);
    return [url(f), res];
  }));
  const old = await current();
  if (old) {
    const eq = await Promise.all(files.map(async ([u, res]) => same(await old.cache.match(u), res.clone())));
    if (eq.every(Boolean)) return false;
  }
  const name = PREFIX + String(Date.now()).padStart(15, '0');
  const cache = await caches.open(name);
  // Drop the server's max-age: with it, a refreshed page can reuse the old app.js from memory
  // without asking here, mixing two versions.
  await Promise.all(files.map(async ([u, res]) => cache.put(u, new Response(await res.blob(), {
    headers: { 'content-type': res.headers.get('content-type') || '', 'cache-control': 'no-cache' },
  }))));
  await cache.put(url(DONE), new Response(''));
  for (const n of await caches.keys()) if (n.startsWith(PREFIX) && n !== name) await caches.delete(n);
  return true;
}

let checking = null;
const check = () => checking ||= refresh().catch(() => false).finally(() => { checking = null; });

self.addEventListener('install', e => {
  self.skipWaiting();
  // Fails, and is retried later, unless a complete copy is saved. An existing one is left to the check.
  e.waitUntil(current().then(c => c || refresh()));
});

const tell = async () => { for (const c of await self.clients.matchAll()) c.postMessage('updated'); };
self.addEventListener('activate', e => e.waitUntil((async () => {
  const older = (await caches.keys()).filter(n => n.startsWith('chrono-') && !n.startsWith(PREFIX));
  await Promise.all(older.map(n => caches.delete(n)));
  await self.clients.claim();
  if (older.length) await tell(); // open pages came from the older copy
})()));
self.addEventListener('message', e => { if (e.data === 'check') e.waitUntil(check().then(changed => changed && tell())); });

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url); u.search = u.hash = '';
  if (u.href === url('index.html')) u.href = url('./');
  if (!FILES.some(f => url(f) === u.href)) return;
  e.respondWith(current().then(c => c && c.cache.match(u.href)).then(hit => hit || fetch(e.request)));
});

// Used where pages can't show notifications themselves (Android).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async ([c]) => {
    if (!c) return self.clients.openWindow('./');
    c.postMessage('show-timer');
    return c.focus();
  }));
});
