/**
 * ============================================================================
 *  frontend/js/auth-guard.js — Protection des pages côté client
 * ============================================================================
 *
 *  À inclure en haut des pages qui nécessitent une connexion (ex : /accueil,
 *  /caisse, /admin…). Si aucun token n'est présent en localStorage, on
 *  redirige immédiatement vers /login.
 *
 *  ATTENTION : ce garde est UNIQUEMENT côté client, pour l'ergonomie. La
 *  vraie sécurité est côté serveur (middleware JWT sur les routes API). Un
 *  utilisateur malveillant pourrait contourner ce garde, mais il n'aurait
 *  accès à aucune donnée sans token valide accepté par le backend.
 * ============================================================================
 */

(function () {
  const token = localStorage.getItem('token');
  if (!token) {
    location.href = '/login';
  }
})();
