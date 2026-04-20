/**
 * admin.js — Script commun à toutes les pages admin
 * Vérifie le rôle et met en surbrillance le lien actif.
 */
(function () {
  const user = JSON.parse(localStorage.getItem('user') || '{}');

  // Rediriger si rôle insuffisant
  if (!['admin', 'gerant'].includes(user.role)) {
    location.href = '/';
    return;
  }

  // Le lien "Utilisateurs" n'est visible que pour l'admin
  if (user.role === 'admin') {
    document.querySelectorAll('#lien-utilisateurs, #card-utilisateurs').forEach(el => {
      el.classList.remove('hidden');
    });
  }

  // Mettre en surbrillance le lien du menu correspondant à la page courante
  document.querySelectorAll('.nav-item').forEach(a => {
    if (a.href.includes(window.location.pathname)) {
      a.classList.add('bg-gray-700', 'text-white');
    }
  });
})();
