/**
 * produits.js — Logique CRUD des produits
 */
(function () {
  const $tbody    = document.getElementById('tbody-produits');
  const $modal    = document.getElementById('modal');
  const $form     = document.getElementById('form-produit');
  const $erreur   = document.getElementById('erreur');
  const $mErreur  = document.getElementById('modal-erreur');
  const $filtreC  = document.getElementById('filtre-cat');
  const $filtreA  = document.getElementById('filtre-actif');

  let categories = [];

  function affErr(msg) { $erreur.textContent = msg; $erreur.classList.remove('hidden'); }
  function affErrM(msg) { $mErreur.textContent = msg; $mErreur.classList.remove('hidden'); }
  function masqErrM() { $mErreur.classList.add('hidden'); }

  // Chargement des catégories pour le filtre et le formulaire
  async function chargerCategories() {
    try {
      const data = await api('/categories?actif=1');
      categories = data.categories;
      // Filtre
      $filtreC.innerHTML = '<option value="">Toutes les catégories</option>' +
        categories.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
      // Select du formulaire
      document.getElementById('prod-cat').innerHTML =
        categories.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
    } catch (e) { /* silencieux */ }
  }

  function ouvrirModal(prod = null) {
    masqErrM();
    const $id = document.getElementById('prod-id');
    if (prod) {
      document.getElementById('modal-titre').textContent = 'Modifier le produit';
      $id.value = prod.id;
      document.getElementById('prod-cat').value   = prod.category_id;
      document.getElementById('prod-nom').value   = prod.nom;
      document.getElementById('prod-desc').value  = prod.description || '';
      document.getElementById('prod-prix').value  = prod.prix;
      document.getElementById('prod-prix-achat').value = prod.prix_achat || '';
      document.getElementById('prod-codebarre').value  = prod.code_barre || '';
    } else {
      document.getElementById('modal-titre').textContent = 'Nouveau produit';
      $id.value = '';
      $form.reset();
    }
    $modal.classList.remove('hidden');
    document.getElementById('prod-nom').focus();
  }

  function fermerModal() { $modal.classList.add('hidden'); }

  document.getElementById('btn-nouveau').addEventListener('click', () => ouvrirModal());
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);
  $modal.addEventListener('click', e => { if (e.target === $modal) fermerModal(); });
  $filtreC.addEventListener('change', charger);
  $filtreA.addEventListener('change', charger);

  async function charger() {
    const params = new URLSearchParams();
    if ($filtreC.value) params.set('category_id', $filtreC.value);
    if ($filtreA.checked) params.set('actif', '1');
    try {
      $erreur.classList.add('hidden');
      const data = await api('/products?' + params);
      if (!data.products.length) {
        $tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-gray-400">Aucun produit</td></tr>';
        return;
      }
      $tbody.innerHTML = data.products.map(p => `
        <tr class="${!p.actif ? 'opacity-40' : ''}">
          <td class="px-4 py-3 font-medium">${p.nom}</td>
          <td class="px-4 py-3">
            <span class="px-2 py-0.5 rounded text-xs text-white"
                  style="background:${p.categorie_couleur || '#6B7280'}">${p.categorie_nom}</span>
          </td>
          <td class="px-4 py-3 text-right font-semibold text-green-700">${Number(p.prix).toFixed(2)} MAD</td>
          <td class="px-4 py-3 text-gray-400 font-mono text-xs">${p.code_barre || '—'}</td>
          <td class="px-4 py-3">
            <span class="px-2 py-1 rounded text-xs ${p.actif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}">
              ${p.actif ? 'Actif' : 'Inactif'}
            </span>
          </td>
          <td class="px-4 py-3 text-right space-x-2">
            ${p.actif ? `<button class="btn-edit text-blue-600 hover:underline text-sm" data-id="${p.id}">Modifier</button>` : ''}
            ${p.actif ? `<button class="btn-del text-red-500 hover:underline text-sm" data-id="${p.id}">Désactiver</button>` : ''}
          </td>
        </tr>
      `).join('');

      $tbody.querySelectorAll('.btn-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = data.products.find(x => x.id == btn.dataset.id);
          if (p) ouvrirModal(p);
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
    const id = document.getElementById('prod-id').value;
    const body = {
      category_id:  parseInt(document.getElementById('prod-cat').value, 10),
      nom:          document.getElementById('prod-nom').value.trim(),
      description:  document.getElementById('prod-desc').value.trim() || null,
      prix:         parseFloat(document.getElementById('prod-prix').value),
      prix_achat:   document.getElementById('prod-prix-achat').value !== ''
                      ? parseFloat(document.getElementById('prod-prix-achat').value) : null,
      code_barre:   document.getElementById('prod-codebarre').value.trim() || null,
    };
    try {
      if (id) {
        await api(`/products/${id}`, { method: 'PUT', body });
      } else {
        await api('/products', { method: 'POST', body });
      }
      fermerModal();
      charger();
    } catch (e) {
      affErrM(e.message);
    }
  });

  async function desactiver(id) {
    if (!confirm('Désactiver ce produit ?')) return;
    try {
      await api(`/products/${id}`, { method: 'DELETE' });
      charger();
    } catch (e) {
      affErr(e.message);
    }
  }

  chargerCategories().then(charger);
})();
