/**
 * accueil.js — Logique de la page d'accueil (Phase 2)
 *
 * Responsabilités :
 *  - Afficher le nom/rôle de l'utilisateur connecté
 *  - Montrer ou masquer les tuiles selon le rôle
 *  - Vérifier que le token serveur est encore valide (/me)
 *  - Gérer la déconnexion
 */
(function () {

  // ── Libellés lisibles pour chaque rôle ──
  const LIBELLES_ROLE = {
    admin:    'Administrateur',
    gerant:   'Gérant',
    caissier: 'Caissier',
    serveur:  'Serveur / Vendeur',
    cuisine:  'Cuisine / Bar',
  };

  // ── Lecture des infos locales (instantanée, pas besoin d'attendre le réseau) ──
  const userRaw = localStorage.getItem('user');
  if (!userRaw) { location.href = '/login'; return; }

  let user;
  try {
    user = JSON.parse(userRaw);
  } catch (_) {
    localStorage.clear();
    location.href = '/login';
    return;
  }

  // Afficher le nom, prénom et rôle dans le header
  const prenom = user.prenom || user.username || 'Utilisateur';
  document.getElementById('prenom-accueil').textContent   = prenom;
  document.getElementById('nom-utilisateur').textContent  = `${user.prenom || ''} ${user.nom || ''}`.trim();
  document.getElementById('role-utilisateur').textContent = LIBELLES_ROLE[user.role] || user.role;

  // Afficher la date du jour en français
  const dateStr = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  });
  // Capitaliser la première lettre
  document.getElementById('date-accueil').textContent =
    dateStr.charAt(0).toUpperCase() + dateStr.slice(1);

  // ── Affichage conditionnel des tuiles selon le rôle ──
  afficherTuiles(user.role);

  function afficherTuiles(role) {
    // Tuile Caisse : visible pour tout le monde SAUF cuisine
    if (role !== 'cuisine') {
      document.getElementById('tuile-caisse').classList.remove('hidden');
    }

    // Tuile Administration : visible uniquement pour admin et gerant
    if (role === 'admin' || role === 'gerant') {
      document.getElementById('tuile-admin').classList.remove('hidden');
    }

    // Tuile Serveur : visible pour serveur, gerant et admin (Phase 4)
    if (['serveur', 'gerant', 'admin', 'caissier'].includes(role)) {
      document.getElementById('tuile-serveur').classList.remove('hidden');
    }

    // Tuile Cuisine : visible pour cuisine et admin
    if (role === 'cuisine' || role === 'admin') {
      document.getElementById('tuile-cuisine').classList.remove('hidden');
    }

    // Tuile Tableau de bord : visible pour admin et gerant (Phase 7)
    if (role === 'admin' || role === 'gerant') {
      document.getElementById('tuile-dashboard').classList.remove('hidden');
    }
  }

  // ── Charger le nom du commerce depuis le serveur ──
  api('/setup/status').then(data => {
    if (data.business?.nom) {
      document.getElementById('nom-commerce-header').textContent = data.business.nom;
    }
  }).catch(() => { /* silencieux */ });

  // ── Vérification du token auprès du serveur ──
  // api.js renvoie automatiquement vers /login si 401, pas besoin de gérer ici
  api('/auth/me').catch(() => {
    // Erreur réseau (non-401) : on reste silencieux, l'utilisateur voit quand même la page
  });

  // ── PWA : enregistrement du service worker ──
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/js/sw.js').catch(() => {
      // Silencieux — le SW est un bonus, pas critique
    });
  }

  // ── Bouton déconnexion ──
  document.getElementById('btn-logout').addEventListener('click', async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch (_) { /* ignoré — le logout côté serveur est informatif */ }

    // Nettoyer le stockage local et rediriger
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    location.href = '/login';
  });

})();
