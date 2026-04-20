/**
 * caisse.js — Interface caisse tactile (Phase 3 + Phase 6)
 *
 * Nouveautés Phase 3 :
 *  - Bouton "Imprimer le ticket" après chaque paiement (ouvre onglet HTML)
 *  - Client WebSocket pour recevoir les confirmations KDS (item prêt)
 *  - Fix : ticket_numero lu depuis data.ticket_numero (remonté par le serveur)
 *  - Notification toast quand la cuisine marque un item comme prêt
 *
 * Nouveautés Phase 6 :
 *  - Recherche et attachement client (fidélité)
 *  - Application de codes promo
 *  - Affichage de la remise dans le panier
 *  - Bouton "Facture professionnelle" après paiement
 *  - Affichage des points gagnés après paiement
 */
(function () {

  const moi = JSON.parse(localStorage.getItem('user') || '{}');

  // ── État local ──────────────────────────────────────────────────────────────
  let commandeCourante = { id: null, items: [], total_ttc: 0 };
  let categorieActive  = null;
  let shiftId          = null;
  let ws               = null;
  let wsReconnectTimer = null;
  let dernierOrderId   = null; // pour le bouton "imprimer"

  // Phase 6 — état client et promo
  let clientActif  = null; // { id, nom, prenom, telephone, points }
  let promoActive  = null; // { code, libelle, remise_montant }
  let timerClient  = null; // délai pour la recherche client

  // ── Raccourcis DOM ──────────────────────────────────────────────────────────
  const $categories      = document.getElementById('liste-categories');
  const $grille          = document.getElementById('grille-produits');
  const $listePanier     = document.getElementById('liste-panier');
  const $panierVide      = document.getElementById('panier-vide');
  const $totalTtc        = document.getElementById('total-ttc');
  const $btnPayer        = document.getElementById('btn-payer');
  const $btnVider        = document.getElementById('btn-vider-panier');
  const $overlayShift    = document.getElementById('overlay-shift');
  const $modalPaiement   = document.getElementById('modal-paiement');
  const $modalTicket     = document.getElementById('modal-ticket');
  const $modalErreur     = document.getElementById('modal-erreur');
  const $paiementEspeces = document.getElementById('paiement-especes');
  const $paiementCarte   = document.getElementById('paiement-carte');
  const $blocRendu       = document.getElementById('bloc-rendu');
  const $renduMonnaie    = document.getElementById('rendu-monnaie');

  // ── Helpers ─────────────────────────────────────────────────────────────────
  function formatMAD(val) {
    return Number(val || 0).toFixed(2).replace('.', ',') + ' MAD';
  }

  // ── Initialisation ──────────────────────────────────────────────────────────
  async function init() {
    try {
      const meta = await api('/setup/status');
      if (meta.business?.nom) {
        document.getElementById('nom-commerce').textContent = meta.business.nom;
      }
    } catch (_) {}

    document.getElementById('info-caissier').textContent =
      `${moi.prenom || ''} ${moi.nom || ''}`.trim() || moi.username || 'Caissier';

    await verifierShift();
    await chargerCategories();
    connecterWS(); // Phase 3 : connexion WebSocket
  }

  // ── WebSocket client (Phase 3) ───────────────────────────────────────────────
  function connecterWS() {
    const token = localStorage.getItem('token');
    if (!token) return;

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
      if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        // Notification quand la cuisine marque un item prêt
        if (msg.type === 'kds:item_mis_a_jour' && msg.data?.statut === 'pret') {
          const nom = msg.data?.item?.nom || 'Un article';
          afficherErreurFugace(`✅ "${nom}" est prêt en cuisine`, 'green');
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      wsReconnectTimer = setTimeout(connecterWS, 5000);
    };
    ws.onerror = () => ws.close();
  }

  // ── Shift ───────────────────────────────────────────────────────────────────
  async function verifierShift() {
    try {
      const data = await api('/shifts/courant');
      if (data.shift) {
        shiftId = data.shift.id;
        $overlayShift.classList.add('hidden');
        document.getElementById('badge-shift').classList.remove('hidden');
      } else {
        $overlayShift.classList.remove('hidden');
        document.getElementById('badge-shift').classList.add('hidden');
      }
    } catch (_) {
      $overlayShift.classList.remove('hidden');
    }
  }

  document.getElementById('btn-ouvrir-caisse').addEventListener('click', async () => {
    const fonds = parseFloat(document.getElementById('fonds-ouverture').value) || 0;
    try {
      const data = await api('/shifts/ouvrir', { method: 'POST', body: { fonds_ouverture: fonds } });
      shiftId = data.shift.id;
      $overlayShift.classList.add('hidden');
      document.getElementById('badge-shift').classList.remove('hidden');
    } catch (e) {
      alert('Impossible d\'ouvrir la caisse : ' + e.message);
    }
  });

  document.getElementById('btn-fermer-caisse').addEventListener('click', async () => {
    if (!shiftId) return;
    if (!confirm('Fermer la caisse maintenant ? Les totaux seront calculés.')) return;
    try {
      await api('/shifts/fermer', { method: 'POST' });
      shiftId = null;
      document.getElementById('badge-shift').classList.add('hidden');
      $overlayShift.classList.remove('hidden');
    } catch (e) {
      alert('Erreur fermeture caisse : ' + e.message);
    }
  });

  // ── Catégories ───────────────────────────────────────────────────────────────
  async function chargerCategories() {
    try {
      const data = await api('/categories?actif=1');
      const cats = data.categories || [];

      if (!cats.length) {
        $categories.innerHTML = '<p class="text-gray-400 text-xs px-2 py-4 text-center">Aucune catégorie</p>';
        return;
      }

      $categories.innerHTML = cats.map(c => `
        <button class="btn-categorie w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium
                       text-gray-300 hover:bg-gray-700 transition truncate"
                data-id="${c.id}"
                style="border-left: 3px solid ${c.couleur || '#6B7280'}">
          ${c.nom}
        </button>
      `).join('');

      $categories.querySelectorAll('.btn-categorie').forEach(btn => {
        btn.addEventListener('click', () => {
          categorieActive = btn.dataset.id;
          $categories.querySelectorAll('.btn-categorie').forEach(b => {
            b.classList.remove('bg-blue-600', 'text-white');
            b.classList.add('text-gray-300');
          });
          btn.classList.add('bg-blue-600', 'text-white');
          btn.classList.remove('text-gray-300');
          chargerProduits(categorieActive);
        });
      });

      $categories.querySelector('.btn-categorie')?.click();
    } catch (_) {
      $categories.innerHTML = '<p class="text-red-400 text-xs px-2 py-4">Erreur chargement</p>';
    }
  }

  // ── Produits ─────────────────────────────────────────────────────────────────
  async function chargerProduits(categoryId) {
    $grille.innerHTML = '<p class="text-gray-400 text-sm col-span-full text-center py-8">Chargement…</p>';
    try {
      const params = new URLSearchParams({ actif: '1' });
      if (categoryId) params.set('category_id', categoryId);
      const data = await api('/products?' + params);
      const produits = data.products || [];

      if (!produits.length) {
        $grille.innerHTML = '<p class="text-gray-400 text-sm col-span-full text-center py-8">Aucun produit dans cette catégorie</p>';
        return;
      }

      $grille.innerHTML = produits.map(p => `
        <button class="btn-produit flex flex-col justify-between h-24 bg-gray-600 hover:bg-gray-500
                       rounded-xl p-3 text-left transition active:scale-95 border border-transparent
                       hover:border-gray-400"
                data-id="${p.id}">
          <span class="text-white text-sm font-medium leading-tight line-clamp-2">${p.nom}</span>
          <span class="text-green-400 font-bold text-sm mt-auto">${Number(p.prix).toFixed(2)} MAD</span>
        </button>
      `).join('');

      $grille.querySelectorAll('.btn-produit').forEach(btn => {
        btn.addEventListener('click', () => {
          const prod = produits.find(p => p.id == btn.dataset.id);
          if (prod) ajouterProduit(prod);
        });
      });
    } catch (e) {
      $grille.innerHTML = `<p class="text-red-400 text-sm col-span-full text-center py-8">Erreur : ${e.message}</p>`;
    }
  }

  // ── Panier ───────────────────────────────────────────────────────────────────
  async function ajouterProduit(prod) {
    try {
      if (!commandeCourante.id) {
        const data = await api('/orders', { method: 'POST', body: {} });
        commandeCourante.id = data.order.id;

        // Phase 6 : rattacher le client si déjà sélectionné
        if (clientActif) {
          try {
            await api(`/orders/${commandeCourante.id}/client`, {
              method: 'POST', body: { client_id: clientActif.id },
            });
          } catch (_) {}
        }
      }

      const itemExistant = commandeCourante.items.find(i => i.product_id == prod.id);

      if (itemExistant) {
        await api(
          `/orders/${commandeCourante.id}/items/${itemExistant.id}`,
          { method: 'PUT', body: { quantite: itemExistant.quantite + 1 } }
        );
      } else {
        await api(
          `/orders/${commandeCourante.id}/items`,
          { method: 'POST', body: { product_id: prod.id, quantite: 1 } }
        );
      }
      await rafraichirCommande();
    } catch (e) {
      afficherErreurFugace('Erreur ajout produit : ' + e.message);
    }
  }

  async function rafraichirCommande() {
    if (!commandeCourante.id) { rendreListePanier([]); return; }
    try {
      const data = await api(`/orders/${commandeCourante.id}`);
      commandeCourante.items     = data.order.items || [];
      commandeCourante.total_ttc = data.order.total_ttc || 0;
      rendreListePanier(commandeCourante.items);
    } catch (_) {
      afficherErreurFugace('Erreur synchronisation commande');
    }
  }

  function rendreListePanier(items) {
    const total = items.reduce((s, i) => s + i.prix_unitaire * i.quantite, 0);
    commandeCourante.total_ttc = total;
    $totalTtc.textContent = formatMAD(total);

    if (!items.length) {
      $panierVide.classList.remove('hidden');
      $btnVider.classList.add('hidden');
      $btnPayer.disabled = true;
      $btnPayer.className = 'w-full py-4 rounded-xl font-bold text-lg bg-gray-200 text-gray-400 cursor-not-allowed disabled:opacity-60';
      $listePanier.querySelectorAll('.item-panier').forEach(el => el.remove());
      return;
    }

    $panierVide.classList.add('hidden');
    $btnVider.classList.remove('hidden');
    $btnPayer.disabled = false;
    $btnPayer.className = 'w-full py-4 rounded-xl font-bold text-lg bg-green-600 text-white cursor-pointer hover:bg-green-700 transition';

    $listePanier.querySelectorAll('.item-panier').forEach(el => el.remove());

    items.forEach(item => {
      // Indicateur KDS statut (Phase 3)
      const statutIcon = { attente: '', en_preparation: '🔵', pret: '✅', servi: '✓' }[item.statut] || '';

      const div = document.createElement('div');
      div.className = 'item-panier flex items-center gap-2 px-3 py-2 border-b border-gray-100';
      div.innerHTML = `
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium text-gray-800 truncate">${statutIcon} ${item.nom}</p>
          <p class="text-xs text-gray-400">${Number(item.prix_unitaire).toFixed(2)} MAD × ${item.quantite}</p>
        </div>
        <div class="flex items-center gap-1">
          <button class="btn-moins w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-600 text-sm flex items-center justify-center font-bold"
                  data-id="${item.id}" data-qte="${item.quantite}">−</button>
          <span class="w-6 text-center text-sm font-medium">${item.quantite}</span>
          <button class="btn-plus w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-600 text-sm flex items-center justify-center font-bold"
                  data-id="${item.id}" data-qte="${item.quantite}">+</button>
          <button class="btn-suppr w-6 h-6 rounded bg-red-50 hover:bg-red-100 text-red-400 text-xs flex items-center justify-center ml-1"
                  data-id="${item.id}">✕</button>
        </div>
        <div class="w-16 text-right text-sm font-semibold text-gray-700">
          ${(item.prix_unitaire * item.quantite).toFixed(2)}
        </div>`;
      $listePanier.appendChild(div);
    });

    $listePanier.querySelectorAll('.btn-moins').forEach(btn => {
      btn.addEventListener('click', () => {
        const qte = parseInt(btn.dataset.qte);
        qte <= 1 ? supprimerItem(btn.dataset.id) : modifierQuantite(btn.dataset.id, qte - 1);
      });
    });
    $listePanier.querySelectorAll('.btn-plus').forEach(btn => {
      btn.addEventListener('click', () => modifierQuantite(btn.dataset.id, parseInt(btn.dataset.qte) + 1));
    });
    $listePanier.querySelectorAll('.btn-suppr').forEach(btn => {
      btn.addEventListener('click', () => supprimerItem(btn.dataset.id));
    });
  }

  async function modifierQuantite(itemId, qte) {
    try {
      await api(`/orders/${commandeCourante.id}/items/${itemId}`, { method: 'PUT', body: { quantite: qte } });
      await rafraichirCommande();
    } catch (e) { afficherErreurFugace(e.message); }
  }

  async function supprimerItem(itemId) {
    try {
      await api(`/orders/${commandeCourante.id}/items/${itemId}`, { method: 'DELETE' });
      commandeCourante.items = commandeCourante.items.filter(i => i.id != itemId);
      rendreListePanier(commandeCourante.items);
      await rafraichirCommande();
    } catch (e) { afficherErreurFugace(e.message); }
  }

  $btnVider.addEventListener('click', async () => {
    if (!commandeCourante.id || !commandeCourante.items.length) return;
    if (!confirm('Vider tout le panier ?')) return;
    try {
      await api(`/orders/${commandeCourante.id}/annuler`, { method: 'POST' });
      reinitialiserPanier();
    } catch (e) { afficherErreurFugace(e.message); }
  });

  function reinitialiserPanier() {
    commandeCourante = { id: null, items: [], total_ttc: 0 };
    // Réinitialiser aussi client et promo
    reinitialiserClientEtPromo();
    rendreListePanier([]);
  }

  // ── Client (Phase 6) ─────────────────────────────────────────────────────────
  function reinitialiserClientEtPromo() {
    clientActif = null;
    promoActive = null;
    // Réinitialiser l'UI client
    document.getElementById('bloc-recherche-client').classList.remove('hidden');
    document.getElementById('bloc-client-actif').classList.add('hidden');
    document.getElementById('input-client').value = '';
    document.getElementById('suggestions-client').classList.add('hidden');
    // Réinitialiser l'UI promo
    document.getElementById('bloc-promo-saisie').classList.remove('hidden');
    document.getElementById('bloc-promo-actif').classList.add('hidden');
    document.getElementById('input-promo').value = '';
    document.getElementById('promo-erreur').classList.add('hidden');
    // Cacher les lignes remise
    document.getElementById('bloc-sous-total').classList.add('hidden');
    document.getElementById('bloc-remise-ligne').classList.add('hidden');
  }

  // Recherche client avec délai
  document.getElementById('input-client').addEventListener('input', (e) => {
    clearTimeout(timerClient);
    const q = e.target.value.trim();
    if (q.length < 2) {
      document.getElementById('suggestions-client').classList.add('hidden');
      return;
    }
    timerClient = setTimeout(() => rechercherClient(q), 300);
  });

  async function rechercherClient(q) {
    try {
      const clients = await api(`/clients/recherche?q=${encodeURIComponent(q)}`);
      const sugg = document.getElementById('suggestions-client');
      if (!clients.length) {
        sugg.innerHTML = '<div class="px-3 py-2 text-gray-400 text-xs">Aucun client trouvé</div>';
        sugg.classList.remove('hidden');
        return;
      }
      sugg.innerHTML = clients.map(c => `
        <div class="suggestion-client px-3 py-2 hover:bg-blue-50 cursor-pointer text-sm border-b border-gray-100 last:border-0"
             data-id="${c.id}" data-nom="${escHtmlAttr(c.nom)}" data-prenom="${escHtmlAttr(c.prenom || '')}"
             data-tel="${escHtmlAttr(c.telephone || '')}" data-points="${c.points || 0}">
          <span class="font-medium">${c.prenom ? c.prenom + ' ' : ''}${c.nom}</span>
          ${c.telephone ? `<span class="text-gray-400 text-xs ml-2">${c.telephone}</span>` : ''}
          <span class="text-yellow-500 text-xs ml-2">🌟 ${(c.points || 0).toFixed(0)} pts</span>
        </div>
      `).join('');
      sugg.classList.remove('hidden');

      sugg.querySelectorAll('.suggestion-client').forEach(el => {
        el.addEventListener('click', () => attacherClient({
          id:        parseInt(el.dataset.id),
          nom:       el.dataset.nom,
          prenom:    el.dataset.prenom,
          telephone: el.dataset.tel,
          points:    parseFloat(el.dataset.points),
        }));
      });
    } catch (_) {}
  }

  async function attacherClient(client) {
    if (!commandeCourante.id) {
      // Créer la commande vide si pas encore créée
      try {
        const data = await api('/orders', { method: 'POST', body: {} });
        commandeCourante.id = data.order.id;
      } catch (_) {}
    }
    // Rattacher côté serveur si commande existe
    if (commandeCourante.id) {
      try {
        await api(`/orders/${commandeCourante.id}/client`, {
          method: 'POST', body: { client_id: client.id },
        });
      } catch (_) {} // Pas bloquant si la commande n'existe pas encore
    }
    clientActif = client;

    // Mettre à jour l'UI
    document.getElementById('bloc-recherche-client').classList.add('hidden');
    const blocActif = document.getElementById('bloc-client-actif');
    blocActif.classList.remove('hidden');
    document.getElementById('client-actif-nom').textContent =
      (client.prenom ? client.prenom + ' ' : '') + client.nom;
    document.getElementById('client-actif-points').textContent =
      `🌟 ${(client.points || 0).toFixed(0)} pts`;
    document.getElementById('suggestions-client').classList.add('hidden');
    document.getElementById('input-client').value = '';
  }

  document.getElementById('btn-detacher-client').addEventListener('click', async () => {
    if (commandeCourante.id) {
      try {
        await api(`/orders/${commandeCourante.id}/client`, {
          method: 'POST', body: { client_id: null },
        });
      } catch (_) {}
    }
    clientActif = null;
    document.getElementById('bloc-recherche-client').classList.remove('hidden');
    document.getElementById('bloc-client-actif').classList.add('hidden');
  });

  // ── Code promo (Phase 6) ──────────────────────────────────────────────────────
  document.getElementById('btn-appliquer-promo').addEventListener('click', () => {
    const code = document.getElementById('input-promo').value.trim().toUpperCase();
    if (!code) return;
    appliquerPromo(code);
  });

  document.getElementById('input-promo').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const code = document.getElementById('input-promo').value.trim().toUpperCase();
      if (code) appliquerPromo(code);
    }
  });

  async function appliquerPromo(code) {
    const errEl = document.getElementById('promo-erreur');
    errEl.classList.add('hidden');

    if (commandeCourante.total_ttc <= 0) {
      errEl.textContent = 'Ajoutez d\'abord des articles avant d\'appliquer un code promo.';
      errEl.classList.remove('hidden');
      return;
    }

    try {
      const resultat = await api('/promos/valider', {
        method: 'POST',
        body: { code, total_ttc: commandeCourante.total_ttc },
      });

      if (!resultat.valide) {
        errEl.textContent = resultat.raison;
        errEl.classList.remove('hidden');
        return;
      }

      // Appliquer côté serveur si commande ouverte
      if (commandeCourante.id) {
        await api(`/orders/${commandeCourante.id}/remise`, {
          method: 'POST', body: { type: 'promo', code },
        });
        await rafraichirCommande();
      }

      promoActive = { code, libelle: resultat.libelle, remise_montant: resultat.remise_montant };

      // Mettre à jour l'UI promo
      document.getElementById('bloc-promo-saisie').classList.add('hidden');
      document.getElementById('bloc-promo-actif').classList.remove('hidden');
      document.getElementById('promo-actif-label').textContent = resultat.libelle;
      document.getElementById('promo-actif-remise').textContent =
        `−${resultat.remise_montant.toFixed(2)} MAD`;

      // Mettre à jour les lignes remise dans le panier
      afficherRemisePanier(resultat.remise_montant);

    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  }

  document.getElementById('btn-retirer-promo').addEventListener('click', async () => {
    if (commandeCourante.id) {
      try {
        await api(`/orders/${commandeCourante.id}/remise`, {
          method: 'POST', body: { type: 'effacer' },
        });
        await rafraichirCommande();
      } catch (_) {}
    }
    promoActive = null;
    document.getElementById('bloc-promo-saisie').classList.remove('hidden');
    document.getElementById('bloc-promo-actif').classList.add('hidden');
    document.getElementById('input-promo').value = '';
    document.getElementById('bloc-sous-total').classList.add('hidden');
    document.getElementById('bloc-remise-ligne').classList.add('hidden');
  });

  function afficherRemisePanier(remiseMontant) {
    const totalBrut = commandeCourante.items.reduce(
      (s, i) => s + i.prix_unitaire * i.quantite, 0
    );
    document.getElementById('sous-total-ttc').textContent = formatMAD(totalBrut);
    document.getElementById('remise-affichee').textContent = `−${remiseMontant.toFixed(2)} MAD`;
    document.getElementById('bloc-sous-total').classList.remove('hidden');
    document.getElementById('bloc-remise-ligne').classList.remove('hidden');
  }

  // ── Modal paiement ───────────────────────────────────────────────────────────
  $btnPayer.addEventListener('click', () => {
    if (!commandeCourante.items.length) return;
    $modalErreur.classList.add('hidden');
    $paiementEspeces.value = '';
    $paiementCarte.value   = '';
    $blocRendu.classList.add('hidden');
    document.getElementById('modal-total').textContent = formatMAD(commandeCourante.total_ttc);
    $modalPaiement.classList.remove('hidden');
    $paiementEspeces.focus();
  });

  function calculerRendu() {
    const especes = parseFloat($paiementEspeces.value) || 0;
    const carte   = parseFloat($paiementCarte.value)   || 0;
    const total   = commandeCourante.total_ttc;
    const rendu   = Math.max(0, especes - Math.max(0, total - carte));
    if (especes > 0 && (especes + carte) >= total) {
      $blocRendu.classList.remove('hidden');
      $renduMonnaie.textContent = formatMAD(rendu);
    } else {
      $blocRendu.classList.add('hidden');
    }
  }

  $paiementEspeces.addEventListener('input', calculerRendu);
  $paiementCarte.addEventListener('input', calculerRendu);

  document.getElementById('btn-annuler-paiement').addEventListener('click', () => {
    $modalPaiement.classList.add('hidden');
  });

  document.getElementById('btn-confirmer-paiement').addEventListener('click', async () => {
    const especes = parseFloat($paiementEspeces.value) || 0;
    const carte   = parseFloat($paiementCarte.value)   || 0;
    const total   = commandeCourante.total_ttc;

    if (especes + carte < total - 0.001) {
      $modalErreur.textContent = `Montant insuffisant — reçu : ${formatMAD(especes + carte)}, dû : ${formatMAD(total)}`;
      $modalErreur.classList.remove('hidden');
      return;
    }
    $modalErreur.classList.add('hidden');

    const paiements = [];
    if (especes > 0) paiements.push({ mode: 'especes', montant: especes });
    if (carte   > 0) paiements.push({ mode: 'carte',   montant: carte   });

    try {
      const data = await api(`/orders/${commandeCourante.id}/payer`, {
        method: 'POST',
        body: { paiements },
      });

      $modalPaiement.classList.add('hidden');

      // Phase 3 — stocker l'id pour le bouton imprimer
      dernierOrderId = commandeCourante.id;

      const renduFinal = Math.max(0, especes - Math.max(0, total - carte));

      // Fix Phase 3 : ticket_numero remontée directement dans la réponse
      document.getElementById('ticket-numero').textContent = data.ticket_numero || '—';

      const blocRenduTicket = document.getElementById('ticket-rendu');
      if (renduFinal > 0.005) {
        document.getElementById('ticket-rendu-val').textContent = formatMAD(renduFinal);
        blocRenduTicket.classList.remove('hidden');
      } else {
        blocRenduTicket.classList.add('hidden');
      }

      // Phase 6 — afficher les points gagnés si client attaché
      const blocPoints = document.getElementById('bloc-points-gagnes');
      if (clientActif && data.order?.points_gagnes > 0) {
        document.getElementById('ticket-points').textContent =
          `+${data.order.points_gagnes.toFixed(0)} pts (total : ${(clientActif.points + data.order.points_gagnes).toFixed(0)} pts)`;
        blocPoints.classList.remove('hidden');
      } else {
        blocPoints.classList.add('hidden');
      }

      $modalTicket.classList.remove('hidden');
    } catch (e) {
      $modalErreur.textContent = e.message;
      $modalErreur.classList.remove('hidden');
    }
  });

  // ── Bouton imprimer ticket (Phase 3) ─────────────────────────────────────────
  document.getElementById('btn-imprimer-ticket').addEventListener('click', () => {
    if (!dernierOrderId) return;
    // Ouvre le ticket HTML dans un nouvel onglet — window.print() auto au chargement
    window.open(`/api/tickets/${dernierOrderId}/html`, '_blank');
  });

  // ── Bouton facture professionnelle (Phase 6) ──────────────────────────────────
  document.getElementById('btn-facture').addEventListener('click', () => {
    if (!dernierOrderId) return;
    // Ouvre la facture HTML dans un nouvel onglet — window.print() auto
    const token = localStorage.getItem('token');
    // Télécharger la facture via fetch puis ouvrir dans un blob URL
    // pour inclure le header d'autorisation
    fetch(`/api/factures/${dernierOrderId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.text())
      .then(html => {
        const win = window.open('', '_blank');
        if (win) win.document.write(html);
      })
      .catch(() => afficherErreurFugace('Erreur ouverture facture'));
  });

  // ── Nouveau ticket ────────────────────────────────────────────────────────────
  document.getElementById('btn-nouveau-ticket').addEventListener('click', () => {
    $modalTicket.classList.add('hidden');
    dernierOrderId = null;
    reinitialiserPanier();
  });

  // ── Toast erreur / notification ──────────────────────────────────────────────
  let toastTimeout = null;

  function afficherErreurFugace(msg, couleur = 'red') {
    let toast = document.getElementById('toast-erreur');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toast-erreur';
      toast.className = 'fixed bottom-4 left-1/2 -translate-x-1/2 z-50 text-white px-5 py-2 rounded-xl text-sm shadow-lg transition-opacity';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.backgroundColor = couleur === 'green' ? '#16a34a' : '#b91c1c';
    toast.style.opacity = '1';
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => { toast.style.opacity = '0'; }, 4000);
  }

  // ── Utilitaires ──────────────────────────────────────────────────────────────
  function escHtmlAttr(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // ── Lancement ────────────────────────────────────────────────────────────────
  init();

})();
