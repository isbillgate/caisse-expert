/**
 * imprimantes.js — CRUD complet des imprimantes (Phase 3)
 *
 * Fonctions :
 *  - Lister les imprimantes configurées
 *  - Créer / modifier une imprimante (modal)
 *  - Désactiver (soft-delete)
 *  - Tester la connexion TCP (imprimantes réseau uniquement)
 */
(function () {
  const $tbody   = document.getElementById('tbody-imprimantes');
  const $modal   = document.getElementById('modal');
  const $form    = document.getElementById('form-imprimante');
  const $erreur  = document.getElementById('erreur');
  const $mErreur = document.getElementById('modal-erreur');

  // Libellés lisibles
  const TYPES     = { caisse: 'Caisse', cuisine: 'Cuisine', bar: 'Bar', autre: 'Autre' };
  const CONNEXIONS = { usb: '🔌 USB', reseau: '🌐 Réseau', serie: '🔗 Série', bluetooth: '📶 BT' };

  // Afficher/masquer les blocs selon la connexion choisie
  document.getElementById('imp-connexion').addEventListener('change', afficherChampsConnexion);
  function afficherChampsConnexion() {
    const v = document.getElementById('imp-connexion').value;
    document.getElementById('bloc-reseau').classList.toggle('hidden', v !== 'reseau');
    document.getElementById('bloc-serie').classList.toggle('hidden', v !== 'serie');

    // Rendre l'IP obligatoire uniquement si réseau
    document.getElementById('imp-ip').required = (v === 'reseau');
  }

  function affErr(msg)  { $erreur.textContent = msg; $erreur.classList.remove('hidden'); }
  function affErrM(msg) { $mErreur.textContent = msg; $mErreur.classList.remove('hidden'); }
  function masqErrM()   { $mErreur.classList.add('hidden'); }

  function ouvrirModal(imp = null) {
    masqErrM();
    document.getElementById('imp-id').value       = imp?.id || '';
    document.getElementById('imp-nom').value      = imp?.nom || '';
    document.getElementById('imp-type').value     = imp?.type || 'caisse';
    document.getElementById('imp-connexion').value = imp?.connexion || 'usb';
    document.getElementById('imp-ip').value       = imp?.adresse_ip || '';
    document.getElementById('imp-port').value     = imp?.port_tcp || 9100;
    document.getElementById('imp-serie').value    = imp?.port_serie || '';
    document.getElementById('imp-largeur').value  = imp?.largeur_papier || 80;
    document.getElementById('modal-titre').textContent = imp ? 'Modifier l\'imprimante' : 'Nouvelle imprimante';
    afficherChampsConnexion();
    $modal.classList.remove('hidden');
    document.getElementById('imp-nom').focus();
  }

  function fermerModal() { $modal.classList.add('hidden'); }

  document.getElementById('btn-nouvelle').addEventListener('click', () => ouvrirModal());
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);
  $modal.addEventListener('click', e => { if (e.target === $modal) fermerModal(); });

  // ── Chargement de la liste ──────────────────────────────────────────────────
  async function charger() {
    try {
      $erreur.classList.add('hidden');
      const data = await api('/printers');
      const printers = data.printers || [];

      if (!printers.length) {
        $tbody.innerHTML = '<tr><td colspan="7" class="px-4 py-8 text-center text-gray-400">Aucune imprimante configurée</td></tr>';
        return;
      }

      $tbody.innerHTML = printers.map(p => `
        <tr class="${!p.actif ? 'opacity-40' : ''}">
          <td class="px-4 py-3 font-medium">${p.nom}</td>
          <td class="px-4 py-3 text-gray-600">${TYPES[p.type] || p.type || '—'}</td>
          <td class="px-4 py-3">
            <span class="text-xs bg-gray-100 px-2 py-1 rounded">${CONNEXIONS[p.connexion] || p.connexion || '—'}</span>
          </td>
          <td class="px-4 py-3 font-mono text-xs text-gray-500">
            ${p.connexion === 'reseau' ? `${p.adresse_ip || '—'}:${p.port_tcp || 9100}` : (p.port_serie || '—')}
          </td>
          <td class="px-4 py-3 text-gray-500 text-xs">${p.largeur_papier || 80} mm</td>
          <td class="px-4 py-3">
            <span class="px-2 py-1 rounded text-xs ${p.actif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}">
              ${p.actif ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td class="px-4 py-3 text-right space-x-2">
            ${p.actif ? `<button class="btn-edit text-blue-600 hover:underline text-sm" data-id="${p.id}">Modifier</button>` : ''}
            ${p.actif && p.connexion === 'reseau'
              ? `<button class="btn-test text-purple-600 hover:underline text-sm" data-id="${p.id}">Tester</button>`
              : ''}
            ${p.actif ? `<button class="btn-del text-red-500 hover:underline text-sm" data-id="${p.id}">Désactiver</button>` : ''}
          </td>
        </tr>
      `).join('');

      $tbody.querySelectorAll('.btn-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = printers.find(x => x.id == btn.dataset.id);
          if (p) ouvrirModal(p);
        });
      });

      $tbody.querySelectorAll('.btn-test').forEach(btn => {
        btn.addEventListener('click', () => testerImprimante(btn.dataset.id, btn));
      });

      $tbody.querySelectorAll('.btn-del').forEach(btn => {
        btn.addEventListener('click', () => desactiver(btn.dataset.id));
      });
    } catch (e) {
      affErr('Erreur de chargement : ' + e.message);
    }
  }

  // ── Formulaire de sauvegarde ────────────────────────────────────────────────
  $form.addEventListener('submit', async e => {
    e.preventDefault();
    masqErrM();
    const id = document.getElementById('imp-id').value;
    const connexion = document.getElementById('imp-connexion').value;

    const body = {
      nom:           document.getElementById('imp-nom').value.trim(),
      type:          document.getElementById('imp-type').value,
      connexion,
      largeur_papier: parseInt(document.getElementById('imp-largeur').value, 10),
    };

    if (connexion === 'reseau') {
      body.adresse_ip = document.getElementById('imp-ip').value.trim();
      body.port_tcp   = parseInt(document.getElementById('imp-port').value, 10) || 9100;
    }
    if (connexion === 'serie') {
      body.port_serie = document.getElementById('imp-serie').value.trim();
    }

    try {
      if (id) {
        await api(`/printers/${id}`, { method: 'PUT', body });
      } else {
        await api('/printers', { method: 'POST', body });
      }
      fermerModal();
      charger();
    } catch (e) {
      affErrM(e.message);
    }
  });

  // ── Test de connexion TCP ───────────────────────────────────────────────────
  async function testerImprimante(id, btnEl) {
    const texteOriginal = btnEl.textContent;
    btnEl.textContent = '...';
    btnEl.disabled = true;
    try {
      const data = await api(`/printers/${id}/test`, { method: 'POST' });
      alert(`✅ ${data.message}`);
    } catch (e) {
      alert(`❌ ${e.message}`);
    } finally {
      btnEl.textContent = texteOriginal;
      btnEl.disabled = false;
    }
  }

  // ── Désactivation ───────────────────────────────────────────────────────────
  async function desactiver(id) {
    if (!confirm('Désactiver cette imprimante ?')) return;
    try {
      await api(`/printers/${id}`, { method: 'DELETE' });
      charger();
    } catch (e) {
      affErr(e.message);
    }
  }

  charger();
})();
