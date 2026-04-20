/**
 * cuisine.js — Écran KDS (Kitchen Display System) temps réel
 *
 * Fonctionnement :
 *  - Chargement initial : GET /api/orders/kds → toutes commandes en cours
 *  - Mise à jour temps réel : WebSocket ws://... → événements kds:*
 *  - La cuisine peut changer le statut de chaque item (clic sur bouton)
 *  - Les commandes payées ou annulées disparaissent automatiquement
 *
 * Statuts des items :
 *  attente → en_preparation → pret → servi (retiré de l'écran)
 */
(function () {

  // ── Raccourcis DOM ──────────────────────────────────────────────────────────
  const $contenu   = document.getElementById('contenu-kds');
  const $etatVide  = document.getElementById('etat-vide');
  const $wsDot     = document.getElementById('ws-dot');
  const $wsStatut  = document.getElementById('ws-statut');
  const $badgeAtt  = document.getElementById('badge-attente');
  const $nbAttente = document.getElementById('nb-attente');
  const $sonNotif  = document.getElementById('son-notif');

  // ── État local ──────────────────────────────────────────────────────────────
  // Map orderId → { order, items, element DOM }
  const commandes = new Map();
  let filtreCourant = 'attente'; // attente | en_preparation | tous
  let ws = null;
  let reconnectTimer = null;

  // ── Filtres ─────────────────────────────────────────────────────────────────
  document.querySelectorAll('.btn-filtre').forEach(btn => {
    btn.addEventListener('click', () => {
      filtreCourant = btn.dataset.filtre;
      document.querySelectorAll('.btn-filtre').forEach(b => {
        b.classList.remove('ring-2', 'ring-white');
      });
      btn.classList.add('ring-2', 'ring-white');
      reafficherTout();
    });
  });
  // Activer "attente" par défaut
  document.getElementById('btn-filtre-attente').classList.add('ring-2', 'ring-white');

  // ── Format heure relative ────────────────────────────────────────────────────
  function tempsDepuis(dateStr) {
    const diff = Math.floor((Date.now() - new Date(dateStr)) / 1000);
    if (diff < 60) return `${diff}s`;
    const m = Math.floor(diff / 60);
    if (m < 60) return `${m}min`;
    return `${Math.floor(m / 60)}h${m % 60}`;
  }

  // ── Couleurs de statut ───────────────────────────────────────────────────────
  const STATUT_CONFIG = {
    attente:         { cls: 'statut-attente',        label: 'En attente',      prochain: 'en_preparation', btnLabel: '▶ Démarrer',   btnCls: 'bg-blue-600 hover:bg-blue-700' },
    en_preparation:  { cls: 'statut-en_preparation', label: 'En préparation',  prochain: 'pret',           btnLabel: '✓ Prêt',       btnCls: 'bg-green-600 hover:bg-green-700' },
    pret:            { cls: 'statut-pret',            label: 'Prêt',            prochain: 'servi',          btnLabel: '✓ Servi',      btnCls: 'bg-gray-600 hover:bg-gray-700' },
    servi:           { cls: '',                       label: 'Servi',           prochain: null,             btnLabel: null,           btnCls: '' },
  };

  // ── Rendu d'une carte commande ───────────────────────────────────────────────
  function rendreCarteCommande(orderId) {
    const entry = commandes.get(orderId);
    if (!entry) return;
    const { order, items } = entry;

    // Filtrage : on n'affiche que les items pertinents selon le filtre actif
    const itemsVisibles = filtreCourant === 'tous'
      ? items.filter(i => i.statut !== 'servi')
      : items.filter(i => i.statut === filtreCourant);

    // Si aucun item visible pour ce filtre, masquer la carte
    if (!itemsVisibles.length) {
      if (entry.el) entry.el.classList.add('hidden');
      return;
    }
    if (entry.el) entry.el.classList.remove('hidden');

    // Calculer si la commande est urgente (> 8 minutes)
    const ageMinutes = (Date.now() - new Date(order.cree_le)) / 60000;
    const urgente = ageMinutes > 8;

    // Type de commande
    const TYPE_LABELS = { sur_place: '🪑', emporter: '🥡', livraison: '🛵' };
    const typeIcon = TYPE_LABELS[order.type] || '';

    const lignesItems = itemsVisibles.map(item => {
      const cfg = STATUT_CONFIG[item.statut] || STATUT_CONFIG.attente;
      const btnProchain = cfg.prochain ? `
        <button class="btn-statut mt-1.5 w-full text-xs text-white py-1 rounded-lg ${cfg.btnCls} transition"
                data-order="${orderId}" data-item="${item.id}" data-prochain="${cfg.prochain}">
          ${cfg.btnLabel}
        </button>` : '';

      return `
        <div class="${cfg.cls} rounded-lg p-2 mb-1.5">
          <div class="flex items-center gap-2">
            <span class="text-lg font-bold text-gray-800 w-6 flex-shrink-0">${item.quantite}×</span>
            <span class="font-medium text-gray-900 flex-1 text-sm leading-tight">${item.nom}</span>
          </div>
          ${item.notes ? `<p class="text-xs text-gray-500 mt-0.5 italic">${item.notes}</p>` : ''}
          ${btnProchain}
        </div>`;
    }).join('');

    const html = `
      <div class="bg-white rounded-xl shadow-lg overflow-hidden border-2 ${urgente ? 'urgente border-red-400' : 'border-transparent'}">
        <!-- En-tête commande -->
        <div class="bg-gray-800 px-3 py-2 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="text-white font-bold text-sm">${typeIcon} #${orderId}</span>
            ${order.caissier_nom ? `<span class="text-gray-400 text-xs">${order.caissier_nom}</span>` : ''}
          </div>
          <span class="${ageMinutes > 8 ? 'text-red-400 font-bold' : 'text-gray-300'} text-xs"
                id="age-${orderId}">
            ${tempsDepuis(order.cree_le)}
          </span>
        </div>
        <!-- Items -->
        <div class="p-3">
          ${lignesItems}
          ${order.notes ? `<p class="text-xs text-orange-600 bg-orange-50 rounded p-1.5 mt-1">📝 ${order.notes}</p>` : ''}
        </div>
      </div>`;

    if (entry.el) {
      entry.el.innerHTML = html;
    } else {
      const div = document.createElement('div');
      div.className = 'carte-commande';
      div.innerHTML = html;
      entry.el = div;
      $contenu.insertBefore(div, $etatVide);
    }

    // Attacher les événements de changement de statut
    entry.el.querySelectorAll('.btn-statut').forEach(btn => {
      btn.addEventListener('click', async () => {
        const iid = btn.dataset.item;
        const oid = btn.dataset.order;
        const nvStatut = btn.dataset.prochain;
        btn.disabled = true;
        btn.textContent = '...';
        try {
          await api(`/orders/${oid}/items/${iid}/statut`, {
            method: 'PATCH',
            body: { statut: nvStatut },
          });
          // La mise à jour viendra via WebSocket — mais on peut aussi rafraîchir localement
        } catch (e) {
          btn.disabled = false;
          btn.textContent = 'Erreur';
        }
      });
    });
  }

  // ── Réafficher toutes les commandes (après changement de filtre) ─────────────
  function reafficherTout() {
    for (const [orderId] of commandes) {
      rendreCarteCommande(orderId);
    }
    mettreAJourEtatVide();
  }

  // ── Afficher l'état vide si aucune carte visible ─────────────────────────────
  function mettreAJourEtatVide() {
    const hasVisible = [...$contenu.querySelectorAll('.carte-commande')]
      .some(el => !el.classList.contains('hidden'));

    $etatVide.classList.toggle('hidden', hasVisible);

    // Badge compteur
    let nbAtt = 0;
    for (const [, entry] of commandes) {
      if (entry.items.some(i => i.statut === 'attente')) nbAtt++;
    }
    $nbAttente.textContent = nbAtt;
    $badgeAtt.classList.toggle('hidden', nbAtt === 0);
  }

  // ── Mise à jour depuis le WS ─────────────────────────────────────────────────
  function appliquerEvenement(type, data) {
    if (type === 'kds:nouvelle_commande') {
      const { order_id, order, items } = data;
      commandes.set(order_id, { order, items, el: commandes.get(order_id)?.el || null });
      rendreCarteCommande(order_id);
      mettreAJourEtatVide();
      jouerNotification();
    }

    else if (type === 'kds:item_mis_a_jour') {
      const { order_id, items, item } = data;
      const entry = commandes.get(order_id);
      if (!entry) return;
      if (items) {
        entry.items = items;
      } else if (item) {
        const idx = entry.items.findIndex(i => i.id === item.id);
        if (idx !== -1) entry.items[idx] = item;
      }
      rendreCarteCommande(order_id);
      mettreAJourEtatVide();
    }

    else if (type === 'kds:item_supprime') {
      const { order_id, item_id, items } = data;
      const entry = commandes.get(order_id);
      if (!entry) return;
      entry.items = items || entry.items.filter(i => i.id !== item_id);
      rendreCarteCommande(order_id);
      mettreAJourEtatVide();
    }

    else if (type === 'kds:commande_payee' || type === 'kds:commande_annulee') {
      const { order_id } = data;
      const entry = commandes.get(order_id);
      if (entry?.el) {
        // Animation de disparition
        entry.el.style.transition = 'opacity 0.5s, transform 0.5s';
        entry.el.style.opacity = '0';
        entry.el.style.transform = 'scale(0.95)';
        setTimeout(() => {
          entry.el?.remove();
          commandes.delete(order_id);
          mettreAJourEtatVide();
        }, 500);
      } else {
        commandes.delete(order_id);
        mettreAJourEtatVide();
      }
    }
  }

  // ── Son de notification ──────────────────────────────────────────────────────
  function jouerNotification() {
    try {
      $sonNotif.currentTime = 0;
      $sonNotif.play().catch(() => {}); // Ignorer si le navigateur bloque
    } catch (_) {}
  }

  // ── Connexion WebSocket ──────────────────────────────────────────────────────
  function connecterWS() {
    const token = localStorage.getItem('token');
    if (!token) return;

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);

    ws.onopen = () => {
      // S'authentifier immédiatement
      ws.send(JSON.stringify({ type: 'auth', token }));
      $wsDot.className = 'w-2.5 h-2.5 rounded-full bg-green-400';
      $wsStatut.textContent = 'Connecté';
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type && msg.type.startsWith('kds:')) {
          appliquerEvenement(msg.type, msg.data);
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      $wsDot.className = 'w-2.5 h-2.5 rounded-full bg-red-500';
      $wsStatut.textContent = 'Déconnecté';
      // Reconnexion automatique toutes les 3 secondes
      reconnectTimer = setTimeout(connecterWS, 3000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  // ── Mise à jour des horloges (toutes les 10s) ────────────────────────────────
  setInterval(() => {
    for (const [orderId, entry] of commandes) {
      const ageEl = document.getElementById(`age-${orderId}`);
      if (ageEl) ageEl.textContent = tempsDepuis(entry.order.cree_le);

      // Ajouter la classe urgente si > 8 min
      const ageMin = (Date.now() - new Date(entry.order.cree_le)) / 60000;
      const carte = entry.el?.querySelector('.bg-white');
      if (carte) {
        carte.classList.toggle('urgente', ageMin > 8);
        carte.classList.toggle('border-red-400', ageMin > 8);
        carte.classList.toggle('border-transparent', ageMin <= 8);
      }
    }
  }, 10_000);

  // ── Chargement initial ───────────────────────────────────────────────────────
  async function charger() {
    try {
      const data = await api('/orders/kds');
      for (const order of data.orders) {
        commandes.set(order.id, {
          order: {
            id: order.id,
            cree_le: order.cree_le,
            type: order.type,
            notes: order.notes,
            caissier_nom: order.caissier_nom,
          },
          items: order.items,
          el: null,
        });
      }
      reafficherTout();
    } catch (e) {
      $etatVide.innerHTML = `<p class="text-red-400">Erreur de chargement : ${e.message}</p>`;
    }
  }

  charger();
  connecterWS();

})();
