/**
 * ============================================================================
 *  middleware/logger.js — Petit logger console des requêtes HTTP
 * ============================================================================
 *
 *  Affiche dans la console : méthode, URL, statut réponse, durée en ms.
 *  Exemple de sortie :
 *    [2026-04-18 13:42:01] POST /api/auth/login → 200 (47 ms)
 *
 *  Pour un projet en production on utiliserait `morgan` ou `pino`, mais ici
 *  un logger custom de 15 lignes est plus pédagogique et sans dépendance.
 * ============================================================================
 */

function horodatage() {
  return new Date().toISOString().replace('T', ' ').substring(0, 19);
}

function logger(req, res, next) {
  const debut = Date.now();

  // On écoute la fin de la réponse pour connaître le code de statut et la durée.
  res.on('finish', () => {
    const duree = Date.now() - debut;
    const statut = res.statusCode;
    // Couleur simple selon le statut (verte < 400, rouge >= 400).
    const couleur = statut >= 500 ? '\x1b[31m' // rouge
                  : statut >= 400 ? '\x1b[33m' // jaune
                  : '\x1b[32m';                // vert
    const reset = '\x1b[0m';
    console.log(
      `[${horodatage()}] ${req.method} ${req.originalUrl} → ${couleur}${statut}${reset} (${duree} ms)`
    );
  });

  next();
}

module.exports = logger;
