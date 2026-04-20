/**
 * utilisateurs.js — Logique CRUD des utilisateurs (admin uniquement)
 */
(function () {
  // Seul l'admin peut accéder à cette page
  const moi = JSON.parse(localStorage.getItem('user') || '{}');
  if (moi.role !== 'admin') { location.href = '/admin'; return; }

  const LIBELLES_ROLE = {
    admin: 'Administrateur', gerant: 'Gérant', caissier: 'Caissier',
    serveur: 'Serveur', cuisine: 'Cuisine',
  };

  const $tbody   = document.getElementById('tbody-users');
  const $modal   = document.getElementById('modal');
  const $form    = document.getElementById('form-user');
  const $erreur  = document.getElementById('erreur');
  const $mErreur = document.getElementById('modal-erreur');
  let enEdition  = false;

  function affErr(msg)  { $erreur.textContent = msg; $erreur.classList.remove('hidden'); }
  function affErrM(msg) { $mErreur.textContent = msg; $mErreur.classList.remove('hidden'); }
  function masqErrM()   { $mErreur.classList.add('hidden'); }

  function ouvrirModal(user = null) {
    masqErrM();
    enEdition = !!user;
    document.getElementById('user-id').value = user?.id || '';
    document.getElementById('user-prenom').value   = user?.prenom  || '';
    document.getElementById('user-nom').value      = user?.nom     || '';
    document.getElementById('user-username').value = user?.username || '';
    document.getElementById('user-role').value     = user?.role    || 'caissier';
    document.getElementById('user-password').value = '';
    document.getElementById('user-pin').value      = '';

    // En mode édition, le mot de passe est optionnel
    const mdpHint  = document.getElementById('mdp-hint');
    const mdpInput = document.getElementById('user-password');
    const pinHint  = document.getElementById('pin-hint');
    if (enEdition) {
      mdpHint.textContent  = '(laisser vide = ne pas changer)';
      mdpInput.required    = false;
      pinHint.textContent  = '(laisser vide = conserver le PIN actuel)';
    } else {
      mdpHint.textContent  = '(obligatoire à la création)';
      mdpInput.required    = true;
      pinHint.textContent  = '(optionnel)';
    }
    document.getElementById('modal-titre').textContent = user ? 'Modifier l\'utilisateur' : 'Nouvel utilisateur';
    $modal.classList.remove('hidden');
    document.getElementById('user-prenom').focus();
  }

  function fermerModal() { $modal.classList.add('hidden'); }

  document.getElementById('btn-nouveau').addEventListener('click', () => ouvrirModal());
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);
  $modal.addEventListener('click', e => { if (e.target === $modal) fermerModal(); });

  async function charger() {
    try {
      $erreur.classList.add('hidden');
      const data = await api('/users');
      if (!data.users.length) {
        $tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-gray-400">Aucun utilisateur</td></tr>';
        return;
      }
      $tbody.innerHTML = data.users.map(u => `
        <tr class="${!u.actif ? 'opacity-40' : ''}">
          <td class="px-4 py-3 font-medium">${u.prenom} ${u.nom}</td>
          <td class="px-4 py-3 text-gray-500 font-mono text-xs">${u.username}</td>
          <td class="px-4 py-3">
            <span class="px-2 py-1 rounded text-xs bg-blue-100 text-blue-800">${LIBELLES_ROLE[u.role] || u.role}</span>
          </td>
          <td class="px-4 py-3">
            <span class="px-2 py-1 rounded text-xs ${u.actif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}">
              ${u.actif ? 'Actif' : 'Inactif'}
            </span>
          </td>
          <td class="px-4 py-3 text-gray-400 text-xs">${u.derniere_connexion ? u.derniere_connexion.slice(0,16) : '—'}</td>
          <td class="px-4 py-3 text-right space-x-2">
            <button class="btn-edit text-blue-600 hover:underline text-sm" data-id="${u.id}">Modifier</button>
            ${u.actif && u.id != moi.id
              ? `<button class="btn-del text-red-500 hover:underline text-sm" data-id="${u.id}">Désactiver</button>`
              : ''}
          </td>
        </tr>
      `).join('');

      $tbody.querySelectorAll('.btn-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          const u = data.users.find(x => x.id == btn.dataset.id);
          if (u) ouvrirModal(u);
        });
      });
      $tbody.querySelectorAll('.btn-del').forEach(btn => {
        btn.addEventListener('click', () => desactiver(btn.dataset.id));
      });
    } catch (e) {
      affErr('Erreur : ' + e.message);
    }
  }

  $form.addEventListener('submit', async e => {
    e.preventDefault();
    masqErrM();
    const id = document.getElementById('user-id').value;
    const body = {
      prenom:   document.getElementById('user-prenom').value.trim(),
      nom:      document.getElementById('user-nom').value.trim(),
      username: document.getElementById('user-username').value.trim(),
      role:     document.getElementById('user-role').value,
    };

    const pw  = document.getElementById('user-password').value;
    const pin = document.getElementById('user-pin').value.trim();

    if (pw) body.password = pw;

    // IMPORTANT : on n'inclut pin dans le body QUE si l'admin a saisi quelque chose.
    // En mode édition, un champ PIN vide signifie "ne pas toucher le PIN existant".
    // Si on envoyait pin:'' à chaque édition, le backend effacerait le PIN en base
    // et la connexion PIN serait impossible.
    // Pour SUPPRIMER explicitement un PIN → utiliser le bouton dédié (à venir).
    if (pin !== '') {
      body.pin = pin;
    }
    try {
      if (id) {
        await api(`/users/${id}`, { method: 'PUT', body });
      } else {
        await api('/users', { method: 'POST', body });
      }
      fermerModal();
      charger();
    } catch (e) {
      affErrM(e.message);
    }
  });

  async function desactiver(id) {
    if (!confirm('Désactiver cet utilisateur ?')) return;
    try {
      await api(`/users/${id}`, { method: 'DELETE' });
      charger();
    } catch (e) {
      affErr(e.message);
    }
  }

  charger();
})();
