/**
 * ============================================================================
 *  login.js — Logique de la page de connexion
 * ============================================================================
 *
 *  Gère :
 *    - la bascule entre mode "mot de passe" et mode "PIN"
 *    - l'affichage du PIN en points (masqué)
 *    - le pavé numérique tactile (clavier physique accepté aussi)
 *    - l'envoi au serveur (POST /api/auth/login)
 *    - le stockage du token en localStorage
 *    - la redirection vers / (accueil) en cas de succès
 * ============================================================================
 */

(function () {
  // --- Si un token existe déjà, on considère la connexion active et on
  //     redirige vers la page d'accueil.
  if (localStorage.getItem('token')) {
    location.href = '/';
    return;
  }

  // --- Sélecteurs DOM -------------------------------------------------------
  const $btnModePassword = document.getElementById('btn-mode-password');
  const $btnModePin = document.getElementById('btn-mode-pin');
  const $formPassword = document.getElementById('form-password');
  const $formPin = document.getElementById('form-pin');
  const $erreur = document.getElementById('erreur');
  const $pinPoints = document.getElementById('pin-points');

  // --- État local -----------------------------------------------------------
  let mode = 'password';     // ou 'pin'
  let pinCourant = '';       // chiffres saisis, max 6

  // --- Helpers --------------------------------------------------------------
  function afficherErreur(msg) {
    $erreur.textContent = msg;
    $erreur.classList.remove('hidden');
  }

  function masquerErreur() {
    $erreur.classList.add('hidden');
    $erreur.textContent = '';
  }

  function basculerMode(nouveauMode) {
    mode = nouveauMode;
    masquerErreur();
    pinCourant = '';
    rendrePinPoints();

    if (nouveauMode === 'password') {
      $formPassword.classList.remove('hidden');
      $formPin.classList.add('hidden');
      $btnModePassword.className = 'flex-1 py-2 text-sm font-medium bg-blue-600 text-white';
      $btnModePin.className = 'flex-1 py-2 text-sm font-medium bg-white text-gray-700 hover:bg-gray-50';
    } else {
      $formPassword.classList.add('hidden');
      $formPin.classList.remove('hidden');
      $btnModePin.className = 'flex-1 py-2 text-sm font-medium bg-blue-600 text-white';
      $btnModePassword.className = 'flex-1 py-2 text-sm font-medium bg-white text-gray-700 hover:bg-gray-50';
    }
  }

  function rendrePinPoints() {
    // Affiche 6 cercles : pleins pour chaque chiffre saisi, vides pour les
    // positions restantes. Si on a 4 chiffres, les 2 derniers sont plus petits.
    $pinPoints.innerHTML = '';
    for (let i = 0; i < 6; i++) {
      const rempli = i < pinCourant.length;
      const d = document.createElement('div');
      d.className = rempli
        ? 'w-4 h-4 bg-blue-600 rounded-full'
        : 'w-4 h-4 border-2 border-gray-300 rounded-full';
      $pinPoints.appendChild(d);
    }
  }

  function connexionReussie(data) {
    // Stocke le token + infos user, puis redirige
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    location.href = '/';
  }

  // --- Bascule mode ---------------------------------------------------------
  $btnModePassword.addEventListener('click', () => basculerMode('password'));
  $btnModePin.addEventListener('click', () => basculerMode('pin'));

  // --- Formulaire mot de passe ----------------------------------------------
  $formPassword.addEventListener('submit', async (e) => {
    e.preventDefault();
    masquerErreur();

    const fd = new FormData($formPassword);
    const username = (fd.get('username') || '').trim();
    const password = fd.get('password') || '';

    if (!username || !password) {
      return afficherErreur('Veuillez saisir votre nom d\'utilisateur et votre mot de passe.');
    }

    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: { mode: 'password', username, password },
      });
      connexionReussie(data);
    } catch (err) {
      afficherErreur(err.message || 'Échec de la connexion.');
    }
  });

  // --- Pavé PIN : touches ----------------------------------------------------
  document.querySelectorAll('[data-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.key;
      if (k === 'C') {
        pinCourant = '';
      } else if (pinCourant.length < 6) {
        pinCourant += k;
      }
      rendrePinPoints();
    });
  });

  // Accepter aussi le clavier physique quand on est en mode PIN
  document.addEventListener('keydown', (e) => {
    if (mode !== 'pin') return;
    if (/^[0-9]$/.test(e.key) && pinCourant.length < 6) {
      pinCourant += e.key;
      rendrePinPoints();
    } else if (e.key === 'Backspace') {
      pinCourant = pinCourant.slice(0, -1);
      rendrePinPoints();
    } else if (e.key === 'Escape') {
      pinCourant = '';
      rendrePinPoints();
    }
  });

  // --- Formulaire PIN -------------------------------------------------------
  $formPin.addEventListener('submit', async (e) => {
    e.preventDefault();
    masquerErreur();

    if (pinCourant.length < 4) {
      return afficherErreur('Le PIN doit contenir au moins 4 chiffres.');
    }

    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: { mode: 'pin', pin: pinCourant },
      });
      connexionReussie(data);
    } catch (err) {
      pinCourant = '';
      rendrePinPoints();
      afficherErreur(err.message || 'Échec de la connexion.');
    }
  });

  // --- Rendu initial --------------------------------------------------------
  rendrePinPoints();
})();
