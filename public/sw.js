/* LifeTree OS · Service Worker
   策略：App shell 文件 cache-first（安装时预缓存），其余请求走网络。
   发布新版本时修改 CACHE 名称；新 worker 安装完成后页面会提示刷新。 */
const CACHE = 'lifetree-sync-v1-20261207';
const ASSETS = ['./', './index.html', './app.css', './app.js', './manifest.json', './icon.png', './icon192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('lifetree-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.pathname.includes('/api/')) return; // 接口请求永不经过缓存
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(cached => cached
    || fetch(e.request).catch(() => (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
