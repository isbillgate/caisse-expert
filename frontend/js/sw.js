/**
 * sw.js — Service Worker PWA de Caisse-Expert (Phase 4)
 *
 * Stratégie :
 *  - Cache les fichiers "shell" de l'application (HTML + JS + CSS essentiels)
 *    pour permettre un chargement hors-ligne des interfaces menu et serveur.
 *  - Les appels API (/api/*) sont toujours faits en réseau (pas mis en cache).
 *  - Version à incrémenter à chaque déploiement pour forcer la mise à jour.
 */

const CACHE_NOM     = 'caisse-expert-v1';
const CACHE_SHELL   = [
  '/',
  '/caisse',
  '/serveur',
  '/cuisine',
  '/login',
  '/js/api.js',
  '/js/auth-guard.js',
  '/css/custom.css',
  '/accueil/accueil.js',
  '/caisse/caisse.js',
  '/serveur/serveur.js',
  '/cuisine/cuisine.js',
];

// ── Installation : mise en cache du shell ──────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NOM).then(cache => {
      // On tente de cacher chaque ressource indépendamment
      // pour que l'échec d'une ressource n'empêche pas les autres
      return Promise.allSettled(
        CACHE_SHELL.map(url =>
          cache.add(url).catch(() => {
            // Silencieux — la ressource sera rechargée depuis le réseau
          })
        )
      );
    })
  );
  // Activer immédiatement (sans attendre que les onglets existants se ferment)
  self.skipWaiting();
});

// ── Activation : supprimer les anciens caches ──────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NOM)
          .map(k => caches.delete(k))
      )
    )
  );
  // Prendre le contrôle de tous les onglets ouverts immédiatement
  self.clients.claim();
});

// ── Stratégie de récupération (fetch) ─────────────────────────────────────
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // 1. Les appels API ne sont JAMAIS mis en cache (toujours réseau)
  if (url.pathname.startsWith('/api/')) {
    return; // Laisser passer sans interception
  }

  // 2. Pour les ressources non-GET (POST, PUT, DELETE…), passer au réseau
  if (event.request.method !== 'GET') {
    return;
  }

  // 3. Stratégie "Network first, cache fallback" :
  //    On essaie le réseau en premier. Si le réseau échoue (hors-ligne),
  //    on sert depuis le cache. Idéal pour une appli LAN.
  event.respondWith(
    fetch(event.request)
      .then(response => {
        // Mettre en cache les réponses OK (sauf les erreurs)
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NOM).then(cache => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => {
        // Réseau indisponible → servir depuis le cache
        return caches.match(event.request).then(cached => {
          if (cached) return cached;
          // Pas dans le cache non plus → page hors-ligne basique
          if (event.request.headers.get('accept')?.includes('text/html')) {
            return new Response(
              `<!DOCTYPE html><html lang="fr"><head>
                <meta charset="UTF-8">
                <title>Hors-ligne</title>
                <style>body{font-family:sans-serif;text-align:center;padding:60px;background:#111827;color:#fff;}
                h1{font-size:2rem;}p{color:#9ca3af;}</style>
              </head><body>
                <h1>📡 Hors-ligne</h1>
                <p>Vérifiez la connexion avec le serveur Caisse-Expert.</p>
              </body></html>`,
              { headers: { 'Content-Type': 'text/html' } }
            );
          }
        });
      })
  );
});
