// Draw Dots — オフラインで動かすための Service Worker
// アプリを更新して公開し直すときは、VERSION の数字を上げる（古い保存ファイルは自動で入れ替わる）
const VERSION = 2;
const CACHE = 'drawdots-v' + VERSION;
const FILES = ['./', './index.html', './enemies-art.js', './manifest.webmanifest', './icon-32.png', './icon-192.png', './icon-512.png', './icon-maskable.png'];
const FONT_CACHE = 'drawdots-fonts';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('drawdots-v') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 見出しの文字（Google Fonts）は一度読めたら手元に残し、オフラインでも使う
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONT_CACHE).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  // アプリ本体は手元の保存を優先（オフラインでも開ける）
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit
    || fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
