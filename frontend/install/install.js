/**
 * ============================================================================
 *  install.js — Logique du wizard d'installation (4 étapes)
 * ============================================================================
 *
 *  Gère :
 *    - l'affichage/cacher des 4 sections (etape-1 à etape-4)
 *    - la synchronisation de la barre de progression
 *    - l'accumulation en mémoire des données saisies (activité + entreprise)
 *    - l'appel final à POST /api/setup/install (à la fin de l'étape 3)
 *    - la redirection vers /login si l'app est déjà installée
 * ============================================================================
 */

(function () {
  // --- État local (persiste tant qu'on n'a pas rechargé la page) ------------
  const etat = {
    etapeCourante: 1,
    activite: null,        // code ex : "restaurant"
    entreprise: null,      // objet {nom, adresse, …}
    admin: null,           // objet {prenom, nom, username, password, pin}
  };

  // --- Sélecteurs DOM -------------------------------------------------------
  const $erreur = document.getElementById('erreur-globale');
  const $btnSuivant1 = document.getElementById('btn-suivant-1');
  const $listeActivites = document.getElementById('liste-activites');
  const $formEntreprise = document.getElementById('form-entreprise');
  const $formAdmin = document.getElementById('form-admin');
  const $btnInstaller = document.getElementById('btn-installer');

  // --- Helpers --------------------------------------------------------------
  function afficherErreur(msg) {
    $erreur.textContent = msg;
    $erreur.classList.remove('hidden');
    // Fait défiler l'erreur dans la vue
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function masquerErreur() {
    $erreur.classList.add('hidden');
    $erreur.textContent = '';
  }

  function allerEtape(n) {
    // Cache toutes les sections puis affiche la bonne
    [1, 2, 3, 4].forEach((i) => {
      document.getElementById('etape-' + i).classList.toggle('hidden', i !== n);
    });
    // Met à jour la barre de progression
    document.querySelectorAll('.progress-dot').forEach((d) => {
      const num = parseInt(d.dataset.dot, 10);
      d.classList.toggle('actif', num === n);
      d.classList.toggle('bg-blue-600', num <= n);
      d.classList.toggle('bg-gray-300', num > n);
    });
    etat.etapeCourante = n;
    masquerErreur();
  }

  // --- Chargement initial : vérifier si déjà installé -----------------------
  async function verifierStatut() {
    try {
      const data = await api('/setup/status');
      if (data.installed) {
        // Déjà installé → on ne doit pas montrer le wizard
        location.href = '/login';
      }
    } catch (err) {
      afficherErreur('Impossible de contacter le serveur. Vérifiez qu\'il est bien démarré.');
    }
  }

  // --- Étape 1 : charger les activités ---------------------------------------
  async function chargerActivites() {
    try {
      const data = await api('/setup/activities');
      data.activities.forEach((a) => {
        const carte = document.createElement('button');
        carte.type = 'button';
        carte.className = 'carte-activite bg-white border-2 border-gray-200 rounded-lg p-4 text-center hover:border-blue-400';
        carte.dataset.code = a.code;
        carte.innerHTML = `
          <div class="text-4xl mb-2">${a.icone}</div>
          <div class="font-medium text-gray-800">${a.nom}</div>
        `;
        carte.addEventListener('click', () => selectionnerActivite(a.code, carte));
        $listeActivites.appendChild(carte);
      });
    } catch (err) {
      afficherErreur('Erreur lors du chargement des activités : ' + err.message);
    }
  }

  function selectionnerActivite(code, carte) {
    // Désélectionne les autres cartes, sélectionne celle-ci
    document.querySelectorAll('.carte-activite').forEach((c) => c.classList.remove('selectionnee'));
    carte.classList.add('selectionnee');
    etat.activite = code;
    $btnSuivant1.disabled = false;
  }

  $btnSuivant1.addEventListener('click', () => {
    if (!etat.activite) return;
    allerEtape(2);
  });

  // --- Navigation "Précédent" (étapes 2 et 3) -------------------------------
  document.querySelectorAll('[data-action="precedent"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      allerEtape(Math.max(1, etat.etapeCourante - 1));
    });
  });

  // --- Étape 2 : formulaire entreprise --------------------------------------
  $formEntreprise.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData($formEntreprise);
    const entreprise = {
      nom: (fd.get('nom') || '').trim(),
      adresse: (fd.get('adresse') || '').trim(),
      ville: (fd.get('ville') || '').trim(),
      telephone: (fd.get('telephone') || '').trim(),
      email: (fd.get('email') || '').trim(),
      ice: (fd.get('ice') || '').trim(),
      if_fiscal: (fd.get('if_fiscal') || '').trim(),
      rc: (fd.get('rc') || '').trim(),
      patente: (fd.get('patente') || '').trim(),
      tva: (fd.get('tva') || '').trim(),
      taux_tva: parseFloat(fd.get('taux_tva')),
    };

    // Validations côté client (doublonnées côté serveur pour sécurité)
    if (!entreprise.nom) {
      return afficherErreur("Le nom du commerce est obligatoire.");
    }
    if (entreprise.ice && !/^\d{15}$/.test(entreprise.ice)) {
      return afficherErreur("L'ICE doit contenir exactement 15 chiffres.");
    }
    if (!Number.isFinite(entreprise.taux_tva) || entreprise.taux_tva < 0 || entreprise.taux_tva > 30) {
      return afficherErreur('Taux de TVA invalide (entre 0 et 30).');
    }

    etat.entreprise = entreprise;
    allerEtape(3);
  });

  // --- Étape 3 : formulaire admin + envoi de l'installation ------------------
  $formAdmin.addEventListener('submit', async (e) => {
    e.preventDefault();
    masquerErreur();

    const fd = new FormData($formAdmin);
    const admin = {
      prenom: (fd.get('prenom') || '').trim(),
      nom: (fd.get('nom') || '').trim(),
      username: (fd.get('username') || '').trim(),
      password: fd.get('password') || '',
      pin: (fd.get('pin') || '').trim() || null,
    };
    const confirm = fd.get('password_confirm') || '';

    if (admin.password.length < 8) {
      return afficherErreur('Le mot de passe doit contenir au moins 8 caractères.');
    }
    if (admin.password !== confirm) {
      return afficherErreur('Les deux mots de passe ne correspondent pas.');
    }
    if (admin.pin && !/^\d{4,6}$/.test(admin.pin)) {
      return afficherErreur('Le PIN doit contenir 4 à 6 chiffres (ou être laissé vide).');
    }

    etat.admin = admin;

    // --- Envoi au serveur --------------------------------------------------
    $btnInstaller.disabled = true;
    const texteOriginal = $btnInstaller.textContent;
    $btnInstaller.textContent = 'Installation en cours…';

    try {
      await api('/setup/install', {
        method: 'POST',
        body: {
          activite: etat.activite,
          entreprise: etat.entreprise,
          admin: etat.admin,
        },
      });
      // Succès → étape 4
      allerEtape(4);
    } catch (err) {
      afficherErreur('Échec de l\'installation : ' + err.message);
      $btnInstaller.disabled = false;
      $btnInstaller.textContent = texteOriginal;
    }
  });

  // --- Démarrage ------------------------------------------------------------
  verifierStatut();
  chargerActivites();
})();
