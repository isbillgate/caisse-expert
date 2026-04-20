/**
 * stocks.js — Gestion du stock des produits (Phase 5)
 *
 * Fonctions :
 *  - Afficher le tableau des stocks avec code couleur (OK / alerte / rupture)
 *  - Saisir des mouvements manuels (entrée, ajustement, sortie)
 *  - Modifier le seuil d'alerte par produit
 *  - Filtrer les produits en alerte
 */
(function () {
  const $tbody    = document.getElementById('tbody-stocks');
  const $modal    = document.getElementById('modal');
  const $form     = document.getElementById('form-mouvement');
  const $erreur   = document.getElementById('erreur');
  const $mErreur  = document.getElementById('modal-erreur');
  const $modalS   = document.getElementById('modal-seuil');

  let produitsCache = []; // Pour le select du modal
  let seuilProduit  = null; // Produit en cours d'édition de seuil

  // ── Filtre alertes ─────────────────────────────────────────────────────────
  document.getElementById('filtre-alerte').addEventListener('change', charger);

  // ── Chargement du tableau ──────────────────────────────────────────────────
  async function charger() {
    try {
      $erreur.classList.add('hidden');
      const alerteOnly = document.getElementById('filtre-alerte').checked;
      const data = await api(`/stocks${alerteOnly ? '?alerte=1' : ''}`);
      produitsCache = data.produits || [];

      // Banner d'alertes
      const $banner = document.getElementById('banner-alertes');
      if (data.nb_alertes > 0) {
        document.getElementById('texte-alertes').textContent =
          `⚠️ ${data.nb_alertes} produit(s) sous le seuil d'alerte — vérifiez vos stocks`;
        $banner.classList.remove('hidden');
      } else {
        $banner.classList.add('hidden');
      }

      if (!produitsCache.length) {
        $tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-8 text-center text-gray-400">
          ${alerteOnly ? 'Aucun produit en alerte ✅' : 'Aucun produit'}
        </td></tr>`;
        return;
      }

      $tbody.innerHTML = produitsCache.map(p => {
        const stock      = Number(p.stock || 0);
        const seuil      = Number(p.stock_mini || 0);
        const enAlerte   = seuil > 0 && stock <= seuil;
        const enRupture  = stock <= 0;

        let statutBadge;
        if (enRupture) {
          statutBadge = '<span class="px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-700 font-bold">Rupture</span>';
        } else if (enAlerte) {
          statutBadge = '<span class="px-2 py-0.5 rounded-full text-xs bg-orange-100 text-orange-700">Alerte</span>';
        } else {
          statutBadge = '<span class="px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-700">OK</span>';
        }

        const stockCouleur = enRupture
          ? 'text-red-600 font-bold'
          : enAlerte ? 'text-orange-600 font-semibold' : 'text-gray-800';

        return `
          <tr class="${enRupture ? 'bg-red-50' : enAlerte ? 'bg-orange-50' : ''}">
            <td class="px-4 py-3 font-medium text-gray-800">${p.nom}</td>
            <td class="px-4 py-3 text-gray-500 text-xs">${p.categorie_nom || '—'}</td>
            <td class="px-4 py-3 text-right ${stockCouleur}">${stock.toFixed(2)} ${p.unite || ''}</td>
            <td class="px-4 py-3 text-right text-gray-500">${seuil > 0 ? seuil.toFixed(2) : '—'}</td>
            <td class="px-4 py-3 text-right text-blue-700">${Number(p.vendu_aujourd_hui || 0).toFixed(2)}</td>
            <td class="px-4 py-3 text-right text-gray-500 text-xs">${Number(p.vendu_30j || 0).toFixed(2)}</td>
            <td class="px-4 py-3 text-center">${statutBadge}</td>
            <td class="px-4 py-3 text-right space-x-1">
              <button class="btn-mouvement-p text-blue-600 hover:underline text-xs" data-id="${p.id}">
                + Mouvement
              </button>
              <button class="btn-seuil text-gray-500 hover:underline text-xs" data-id="${p.id}">
                ⚙️ Seuil
              </button>
            </td>
          </tr>`;
      }).join('');

      $tbody.querySelectorAll('.btn-mouvement-p').forEach(btn => {
        btn.addEventListener('click', () => ouvrirModalMouvement(btn.dataset.id));
      });
      $tbody.querySelectorAll('.btn-seuil').forEach(btn => {
        btn.addEventListener('click', () => ouvrirModalSeuil(btn.dataset.id));
      });

    } catch (e) {
      affErr('Erreur de chargement : ' + e.message);
    }
  }

  // ── Modal mouvement ────────────────────────────────────────────────────────
  function ouvrirModalMouvement(productId = null) {
    masqErrM();
    // Remplir le select produit
    const $sel = document.getElementById('mvt-produit');
    $sel.innerHTML = produitsCache.map(p =>
      `<option value="${p.id}" ${p.id == productId ? 'selected' : ''}>${p.nom}</option>`
    ).join('');
    document.getElementById('mvt-quantite').value = '';
    document.getElementById('mvt-motif').value    = '';
    document.getElementById('mvt-type').value     = 'entree';
    $modal.classList.remove('hidden');
    document.getElementById('mvt-quantite').focus();
  }

  function fermerModal() { $modal.classList.add('hidden'); }

  document.getElementById('btn-mouvement').addEventListener('click', () => ouvrirModalMouvement());
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);
  $modal.addEventListener('click', e => { if (e.target === $modal) fermerModal(); });

  $form.addEventListener('submit', async e => {
    e.preventDefault();
    masqErrM();
    const body = {
      product_id: document.getElementById('mvt-produit').value,
      type:       document.getElementById('mvt-type').value,
      quantite:   parseFloat(document.getElementById('mvt-quantite').value),
      motif:      document.getElementById('mvt-motif').value.trim() || null,
    };
    try {
      await api('/stocks/mouvements', { method: 'POST', body });
      fermerModal();
      charger();
    } catch (e) {
      affErrM(e.message);
    }
  });

  // ── Modal seuil d'alerte ───────────────────────────────────────────────────
  function ouvrirModalSeuil(productId) {
    seuilProduit = produitsCache.find(p => p.id == productId);
    if (!seuilProduit) return;
    document.getElementById('seuil-produit-nom').textContent = seuilProduit.nom;
    document.getElementById('input-seuil').value = seuilProduit.stock_mini || 0;
    $modalS.classList.remove('hidden');
    document.getElementById('input-seuil').focus();
  }

  document.getElementById('btn-annuler-seuil').addEventListener('click', () => {
    $modalS.classList.add('hidden');
    seuilProduit = null;
  });

  document.getElementById('btn-sauver-seuil').addEventListener('click', async () => {
    if (!seuilProduit) return;
    const seuil = parseFloat(document.getElementById('input-seuil').value);
    try {
      await api(`/stocks/${seuilProduit.id}`, { method: 'PUT', body: { stock_mini: seuil } });
      $modalS.classList.add('hidden');
      seuilProduit = null;
      charger();
    } catch (e) {
      alert('Erreur : ' + e.message);
    }
  });
  $modalS.addEventListener('click', e => { if (e.target === $modalS) { $modalS.classList.add('hidden'); seuilProduit = null; } });

  // ── Helpers ────────────────────────────────────────────────────────────────
  function affErr(msg)  { $erreur.textContent = msg; $erreur.classList.remove('hidden'); }
  function affErrM(msg) { $mErreur.textContent = msg; $mErreur.classList.remove('hidden'); }
  function masqErrM()   { $mErreur.classList.add('hidden'); }

  charger();
})();
