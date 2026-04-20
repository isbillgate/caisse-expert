/**
 * categories.js — Logique CRUD des catégories
 */
(function () {
  const $tbody   = document.getElementById('tbody-categories');
  const $modal   = document.getElementById('modal');
  const $form    = document.getElementById('form-categorie');
  const $titre   = document.getElementById('modal-titre');
  const $erreur  = document.getElementById('erreur');
  const $mErreur = document.getElementById('modal-erreur');
  const $id      = document.getElementById('cat-id');
  const $nom     = document.getElementById('cat-nom');
  const $ordre   = document.getElementById('cat-ordre');
  const $couleur = document.getElementById('cat-couleur');
  const $couleurTxt = document.getElementById('cat-couleur-texte');

  // Synchronise les deux champs couleur
  $couleur.addEventListener('input', () => { $couleurTxt.value = $couleur.value; });
  $couleurTxt.addEventListener('input', () => {
    if (/^#[0-9A-Fa-f]{6}$/.test($couleurTxt.value)) {
      $couleur.value = $couleurTxt.value;
    }
  });

  function afficherErreur(msg) { $erreur.textContent = msg; $erreur.classList.remove('hidden'); }
  function afficherErreurModal(msg) { $mErreur.textContent = msg; $mErreur.classList.remove('hidden'); }
  function masquerErreurModal() { $mErreur.classList.add('hidden'); }

  function ouvrirModal(cat = null) {
    masquerErreurModal();
    if (cat) {
      $titre.textContent = 'Modifier la catégorie';
      $id.value = cat.id;
      $nom.value = cat.nom;
      $ordre.value = cat.ordre;
      $couleur.value = cat.couleur || '#3B82F6';
      $couleurTxt.value = cat.couleur || '#3B82F6';
    } else {
      $titre.textContent = 'Nouvelle catégorie';
      $id.value = '';
      $form.reset();
      $couleur.value = '#3B82F6';
      $couleurTxt.value = '#3B82F6';
    }
    $modal.classList.remove('hidden');
    $nom.focus();
  }

  function fermerModal() { $modal.classList.add('hidden'); }

  document.getElementById('btn-nouvelle').addEventListener('click', () => ouvrirModal());
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);
  $modal.addEventListener('click', e => { if (e.target === $modal) fermerModal(); });

  async function charger() {
    try {
      const data = await api('/categories');
      $erreur.classList.add('hidden');
      if (!data.categories.length) {
        $tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-gray-400">Aucune catégorie</td></tr>';
        return;
      }
      $tbody.innerHTML = data.categories.map(c => `
        <tr class="${!c.actif ? 'opacity-40' : ''}">
          <td class="px-4 py-3">
            <span class="inline-block w-6 h-6 rounded-full border"
                  style="background:${c.couleur || '#ccc'}"></span>
          </td>
          <td class="px-4 py-3 font-medium">${c.nom}</td>
          <td class="px-4 py-3 text-gray-500">${c.ordre}</td>
          <td class="px-4 py-3 text-gray-500">${c.printer_nom || '—'}</td>
          <td class="px-4 py-3">
            <span class="px-2 py-1 rounded text-xs ${c.actif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}">
              ${c.actif ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td class="px-4 py-3 text-right space-x-2">
            ${c.actif ? `<button class="btn-edit text-blue-600 hover:underline text-sm" data-id="${c.id}">Modifier</button>` : ''}
            ${c.actif ? `<button class="btn-del text-red-500 hover:underline text-sm" data-id="${c.id}">Désactiver</button>` : ''}
          </td>
        </tr>
      `).join('');

      $tbody.querySelectorAll('.btn-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          const cat = data.categories.find(c => c.id == btn.dataset.id);
          if (cat) ouvrirModal(cat);
        });
      });
      $tbody.querySelectorAll('.btn-del').forEach(btn => {
        btn.addEventListener('click', () => desactiver(btn.dataset.id));
      });
    } catch (e) {
      afficherErreur('Erreur de chargement : ' + e.message);
    }
  }

  $form.addEventListener('submit', async e => {
    e.preventDefault();
    masquerErreurModal();
    const id = $id.value;
    const body = {
      nom: $nom.value.trim(),
      ordre: parseInt($ordre.value, 10) || 0,
      couleur: $couleurTxt.value || $couleur.value,
    };
    try {
      if (id) {
        await api(`/categories/${id}`, { method: 'PUT', body });
      } else {
        await api('/categories', { method: 'POST', body });
      }
      fermerModal();
      charger();
    } catch (e) {
      afficherErreurModal(e.message);
    }
  });

  async function desactiver(id) {
    if (!confirm('Désactiver cette catégorie ?')) return;
    try {
      await api(`/categories/${id}`, { method: 'DELETE' });
      charger();
    } catch (e) {
      afficherErreur(e.message);
    }
  }

  charger();
})();
