/**
 * tables.js — CRUD des tables + affichage QR codes (Phase 4)
 *
 * Chaque table a un token QR unique. L'URL publique est :
 *   http://<serveur>/menu/<token>
 * On génère le QR code côté client avec la bibliothèque qrcodejs.
 */
(function () {
  const $grille  = document.getElementById('grille-tables');
  const $modal   = document.getElementById('modal');
  const $form    = document.getElementById('form-table');
  const $erreur  = document.getElementById('erreur');
  const $mErreur = document.getElementById('modal-erreur');
  const $modalQR = document.getElementById('modal-qr');

  // ID de la table dont on affiche le QR (pour pouvoir régénérer)
  let tableQRCourante = null;

  // Couleurs selon statut
  const COULEUR_STATUT = {
    libre:    'bg-green-100 text-green-800 border-green-200',
    occupee:  'bg-red-100 text-red-800 border-red-200',
    reservee: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  };
  const LIBELLE_STATUT = { libre: 'Libre', occupee: 'Occupée', reservee: 'Réservée' };

  function affErr(msg)  { $erreur.textContent = msg; $erreur.classList.remove('hidden'); }
  function affErrM(msg) { $mErreur.textContent = msg; $mErreur.classList.remove('hidden'); }
  function masqErrM()   { $mErreur.classList.add('hidden'); }

  // ── Charger et afficher toutes les tables ──────────────────────────────────
  async function charger() {
    try {
      $erreur.classList.add('hidden');
      const data = await api('/tables');
      const tables = data.tables || [];

      if (!tables.length) {
        $grille.innerHTML = `
          <div class="col-span-full text-center py-16 text-gray-400">
            <div class="text-6xl mb-3">🪑</div>
            <p class="font-medium">Aucune table configurée</p>
            <p class="text-sm mt-1">Créez votre première table avec le bouton ci-dessus.</p>
          </div>`;
        return;
      }

      $grille.innerHTML = tables.map(t => `
        <div class="bg-white rounded-xl shadow border-2 ${COULEUR_STATUT[t.statut] || 'border-gray-200'} p-4">
          <div class="flex items-start justify-between mb-2">
            <div>
              <p class="text-xl font-bold text-gray-800">Table ${t.numero}</p>
              ${t.zone ? `<p class="text-xs text-gray-500">${t.zone}</p>` : ''}
            </div>
            <span class="px-2 py-0.5 rounded-full text-xs font-medium
                         ${COULEUR_STATUT[t.statut] || 'bg-gray-100 text-gray-600'}">
              ${LIBELLE_STATUT[t.statut] || t.statut}
            </span>
          </div>
          <div class="text-sm text-gray-500 mb-3">
            👥 ${t.capacite} pers.
            ${t.commandes_actives > 0
              ? `<span class="ml-2 text-orange-600 font-medium">• ${t.commandes_actives} commande(s) active(s)</span>`
              : ''}
          </div>
          <div class="flex gap-2 flex-wrap">
            <button class="btn-qr flex-1 px-2 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700"
                    data-id="${t.id}" data-numero="${t.numero}" data-token="${t.qr_token || ''}">
              📱 QR Code
            </button>
            <button class="btn-edit px-2 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-xs hover:bg-gray-200"
                    data-id="${t.id}">
              ✏️ Modifier
            </button>
            ${t.commandes_actives === 0
              ? `<button class="btn-del px-2 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs hover:bg-red-100"
                         data-id="${t.id}">🗑️</button>`
              : ''}
          </div>
        </div>
      `).join('');

      // Attacher les événements
      $grille.querySelectorAll('.btn-qr').forEach(btn => {
        btn.addEventListener('click', () => {
          const t = tables.find(x => x.id == btn.dataset.id);
          if (t) ouvrirQR(t);
        });
      });
      $grille.querySelectorAll('.btn-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          const t = tables.find(x => x.id == btn.dataset.id);
          if (t) ouvrirModal(t);
        });
      });
      $grille.querySelectorAll('.btn-del').forEach(btn => {
        btn.addEventListener('click', () => supprimer(btn.dataset.id));
      });
    } catch (e) {
      affErr('Erreur de chargement : ' + e.message);
    }
  }

  // ── Modal créer / modifier ─────────────────────────────────────────────────
  function ouvrirModal(table = null) {
    masqErrM();
    document.getElementById('table-id').value       = table?.id || '';
    document.getElementById('table-numero').value   = table?.numero || '';
    document.getElementById('table-capacite').value = table?.capacite || 4;
    document.getElementById('table-zone').value     = table?.zone || '';
    document.getElementById('modal-titre').textContent = table ? 'Modifier la table' : 'Nouvelle table';
    $modal.classList.remove('hidden');
    document.getElementById('table-numero').focus();
  }

  function fermerModal() { $modal.classList.add('hidden'); }

  document.getElementById('btn-nouvelle').addEventListener('click', () => ouvrirModal());
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);
  $modal.addEventListener('click', e => { if (e.target === $modal) fermerModal(); });

  $form.addEventListener('submit', async e => {
    e.preventDefault();
    masqErrM();
    const id = document.getElementById('table-id').value;
    const body = {
      numero:   document.getElementById('table-numero').value.trim(),
      capacite: parseInt(document.getElementById('table-capacite').value, 10) || 4,
      zone:     document.getElementById('table-zone').value.trim() || null,
    };
    try {
      if (id) {
        await api(`/tables/${id}`, { method: 'PUT', body });
      } else {
        await api('/tables', { method: 'POST', body });
      }
      fermerModal();
      charger();
    } catch (e) {
      affErrM(e.message);
    }
  });

  // ── Supprimer (soft-delete) ────────────────────────────────────────────────
  async function supprimer(id) {
    if (!confirm('Désactiver cette table ?')) return;
    try {
      await api(`/tables/${id}`, { method: 'DELETE' });
      charger();
    } catch (e) {
      affErr(e.message);
    }
  }

  // ── Afficher le QR Code ────────────────────────────────────────────────────
  function ouvrirQR(table) {
    tableQRCourante = table;
    document.getElementById('qr-table-label').textContent = `Table ${table.numero}`;

    // Vider le conteneur (qrcode.js ne remplace pas, il ajoute)
    const container = document.getElementById('qrcode-container');
    container.innerHTML = '';

    if (!table.qr_token) {
      container.innerHTML = '<p class="text-gray-400 text-sm">Pas encore de QR code — cliquez sur « Nouveau QR »</p>';
      document.getElementById('qr-url-texte').textContent = '';
    } else {
      const url = `${window.location.origin}/menu/${table.qr_token}`;
      document.getElementById('qr-url-texte').textContent = url;

      // Générer le QR code avec qrcodejs
      // eslint-disable-next-line no-undef
      new QRCode(container, {
        text:          url,
        width:         200,
        height:        200,
        colorDark:     '#1e293b',
        colorLight:    '#ffffff',
        correctLevel:  QRCode.CorrectLevel.M,
      });
    }

    $modalQR.classList.remove('hidden');
  }

  document.getElementById('btn-fermer-qr').addEventListener('click', () => {
    $modalQR.classList.add('hidden');
    tableQRCourante = null;
  });
  $modalQR.addEventListener('click', e => {
    if (e.target === $modalQR) {
      $modalQR.classList.add('hidden');
      tableQRCourante = null;
    }
  });

  // Imprimer le QR code : on ouvre une petite fenêtre d'impression
  document.getElementById('btn-imprimer-qr').addEventListener('click', () => {
    const container = document.getElementById('qrcode-container');
    const canvas    = container.querySelector('canvas');
    if (!canvas) return;

    const url      = document.getElementById('qr-url-texte').textContent;
    const label    = document.getElementById('qr-table-label').textContent;
    const imgSrc   = canvas.toDataURL('image/png');
    const business = document.querySelector('title')?.textContent || 'Caisse-Expert';

    const win = window.open('', '_blank', 'width=400,height=500');
    win.document.write(`<!DOCTYPE html><html><head>
      <title>QR ${label}</title>
      <style>
        body { font-family: sans-serif; text-align: center; padding: 20px; }
        img  { width: 200px; height: 200px; }
        p    { font-size: 12px; color: #666; word-break: break-all; margin-top: 8px; }
        h2   { font-size: 18px; margin: 0 0 4px; }
        @media print { button { display: none; } }
      </style>
    </head><body>
      <h2>${label}</h2>
      <p style="font-size:14px;color:#333">Scannez pour commander</p>
      <img src="${imgSrc}" alt="QR Code">
      <p>${url}</p>
      <button onclick="window.print()" style="margin-top:16px;padding:8px 20px;cursor:pointer">
        🖨️ Imprimer
      </button>
      <script>window.onload = () => window.print();<\/script>
    </body></html>`);
    win.document.close();
  });

  // Régénérer le token QR (invalide l'ancien QR imprimé)
  document.getElementById('btn-regenerer-qr').addEventListener('click', async () => {
    if (!tableQRCourante) return;
    if (!confirm('Régénérer le QR code ? L\'ancien QR code sera invalidé.')) return;
    try {
      const data = await api(`/tables/${tableQRCourante.id}/regenerer-qr`, { method: 'POST' });
      tableQRCourante = data.table;
      ouvrirQR(tableQRCourante);
      charger(); // Rafraîchir la grille
    } catch (e) {
      alert('Erreur : ' + e.message);
    }
  });

  // Démarrage
  charger();
})();
