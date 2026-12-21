// Service worker KAIRO Control : l'interface s'ouvre même hors ligne.
// - code de l'application (page, scripts, styles) : RÉSEAU D'ABORD, pour que chaque mise à jour
//   s'affiche immédiatement ; le cache ne sert qu'en secours hors connexion ;
// - polices et icônes : cache d'abord (elles ne changent pas) ;
// - l'API n'est JAMAIS mise en cache (données sensibles, toujours fraîches).
const VERSION = "kairo-v8";
const COQUILLE = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "icons/kairo.svg", "icons/icon-192.png",
  "fonts/space-grotesk-latin-wght-normal.woff2", "fonts/inter-latin-wght-normal.woff2", "fonts/jetbrains-mono-latin-500-normal.woff2"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(COQUILLE.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(cles => Promise.all(cles.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const estCode = url => url.pathname.endsWith("/") || /\.(html|js|css|webmanifest)$/.test(url.pathname);

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  if (e.request.mode === "navigate" || estCode(url)) {
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request.mode === "navigate" ? "index.html" : e.request, copie)); }
      return r;
    }).catch(() => caches.match(e.request.mode === "navigate" ? "index.html" : e.request)));
    return;
  }

  e.respondWith(caches.match(e.request).then(enCache => enCache || fetch(e.request).then(r => {
    if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); }
    return r;
  })));
});
