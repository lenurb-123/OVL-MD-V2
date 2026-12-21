// Service worker KAIRO Control : l'interface s'ouvre instantanément, même hors ligne.
// L'API n'est JAMAIS mise en cache (données sensibles, toujours fraîches).
const VERSION = "kairo-v1";
const COQUILLE = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "icons/kairo.svg", "icons/icon-192.png",
  "fonts/space-grotesk-latin-wght-normal.woff2", "fonts/inter-latin-wght-normal.woff2", "fonts/jetbrains-mono-latin-500-normal.woff2"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(cles => Promise.all(cles.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  // Navigation : réseau d'abord (dernière version), cache en secours.
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then(r => {
      const copie = r.clone();
      caches.open(VERSION).then(c => c.put("index.html", copie));
      return r;
    }).catch(() => caches.match("index.html")));
    return;
  }

  // Fichiers statiques : cache d'abord, mise à jour en arrière-plan.
  e.respondWith(caches.match(e.request).then(enCache => {
    const reseau = fetch(e.request).then(r => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); }
      return r;
    }).catch(() => enCache);
    return enCache || reseau;
  }));
});
