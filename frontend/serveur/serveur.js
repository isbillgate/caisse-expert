/**
 * serveur.js — Interface mobile/tablette pour le personnel de salle (Phase 4)
 *
 * Fonctionnalités :
 *  - Vue grille des tables avec code couleur (libre / occupée / réservée)
 *  - Vue liste des commandes actives (toutes tables)
 *  - Drawer par table : voir les commandes en cours + articles
 *  - Modal pour ajouter des articles à une commande existante ou en créer une
 *  - Mises à jour en temps réel via WebSocket (kds:* events)
 */
(function () {
  // ── Données utilisateur ────────────────────────────────────────────────────
  const userRaw = localStorage.getItem('user');
  if (!userRaw) { location.href = '/login'; return; }
  const moi = JSON.parse(userRaw);

  document.getElementById('info-serveur').textContent =
    `${moi.prenom || moi.username} (${moi.role})`;

  // Seuls admin, gérant et serveur peuvent accéder à cette page
  if (!['admin', 'gerant', 'serveur', 'caissier'].includes(moi.role)) {
    location.href = '/';
    return;
  }

  // ── État local ─────────────────────────────────────────────────────────────
  let tables       = [];    // Liste des tables
  let produits     = [];    // Catalogue complet
  let categories   = [];    // Catégories pour le filtre
  let tableCourante = null; // Table sélectionnée dans le drawer
  let commandeCourante = null; // Commande en cours d'édition dans le modal
  let panier       = [];    // [{product, quantite}] pour le modal ajout

  // ── Onglets ────────────────────────────────────────────────────────────────
  document.getElementById('tab-tables').addEventListener('click', () => {
    basculerVue('tables');
  });
  document.getElementById('tab-commandes').addEventListener('click', () => {
    basculerVue('commandes');
    chargerCommandesActives();
  });

  function basculerVue(vue) {
    const actif  = vue === 'tables';
    document.getElementById('vue-tables').classList.toggle('hidden', !actif);
    document.getElementById('vue-commandes').classList.toggle('hidden', actif);
    document.getElementById('tab-tables').className    = actif ? 'tab-active flex-1 py-2 rounded-lg text-sm font-medium transition' : 'tab-inactive flex-1 py-2 rounded-lg text-sm font-medium transition';
    document.getElementById('tab-commandes').className = !actif ? 'tab-active flex-1 py-2 rounded-lg text-sm font-medium transition' : 'tab-inactive flex-1 py-2 rounded-lg text-sm font-medium transition';
  }

  // ── Chargement initial ─────────────────────────────────────────────────────
  async function init() {
    await Promise.all([chargerTables(), chargerCatalogue()]);
  }

  async function chargerTables() {
    try {
      const data = await api('/tables');
      tables = data.tables || [];
      rendreTableaux();
    } catch (e) {
      document.getElementById('grille-tables-srv').innerHTML =
        `<p class="col-span-full text-red-500 text-sm text-center">${e.message}</p>`;
    }
  }

  async function chargerCatalogue() {
    try {
      const [catData, prodData] = await Promise.all([
        api('/categories?actif=1'),
        api('/products?actif=1'),
      ]);
      categories = catData.categories || [];
      produits   = prodData.products  || [];
    } catch (_) { /* silencieux */ }
  }

  async function chargerCommandesActives() {
    try {
      const data = await api('/orders?statut=ouverte');
      rendreCommandesActives(data.orders || []);
    } catch (e) {
      document.getElementById('liste-commandes-srv').innerHTML =
        `<p class="text-red-500 text-sm text-center">${e.message}</p>`;
    }
  }

  // ── Rendu grille des tables ────────────────────────────────────────────────
  function rendreTableaux() {
    const $g = document.getElementById('grille-tables-srv');
    if (!tables.length) {
      $g.innerHTML = `<div class="col-span-full text-center text-gray-400 py-10">
        <div class="text-4xl mb-2">🪑</div>
        <p>Aucune table configurée</p>
        <p class="text-xs mt-1"><a href="/admin/tables.html" class="text-blue-500 underline">Créer des tables</a></p>
      </div>`;
      return;
    }

    const COULEUR = {
      libre:    'border-green-400 bg-green-50',
      occupee:  'border-red-400 bg-red-50',
      reservee: 'border-yellow-400 bg-yellow-50',
    };
    const POINT = {
      libre:    'bg-green-400',
      occupee:  'bg-red-400',
      reservee: 'bg-yellow-400',
    };

    $g.innerHTML = tables.map(t => `
      <button class="btn-table border-2 rounded-xl p-3 text-center transition flex flex-col items-center gap-1
                     ${COULEUR[t.statut] || 'border-gray-300 bg-white'}"
              data-id="${t.id}">
        <span class="w-2.5 h-2.5 rounded-full ${POINT[t.statut] || 'bg-gray-300'} mb-0.5"></span>
        <span class="font-bold text-gray-800 text-sm leading-tight">T${t.numero}</span>
        ${t.zone ? `<span class="text-gray-400 text-xs">${t.zone}</span>` : ''}
        <span class="text-gray-500 text-xs">👥 ${t.capacite}</span>
        ${t.commandes_actives > 0
          ? `<span class="mt-0.5 px-1.5 py-0.5 bg-orange-500 text-white text-xs rounded-full">${t.commandes_actives}</span>`
          : ''}
      </button>
    `).join('');

    $g.querySelectorAll('.btn-table').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = tables.find(x => x.id == btn.dataset.id);
        if (t) ouvrirDrawer(t);
      });
    });
  }

  // ── Rendu vue commandes actives ────────────────────────────────────────────
  function rendreCommandesActives(commandes) {
    const $l = document.getElementById('liste-commandes-srv');
    if (!commandes.length) {
      $l.innerHTML = `<div class="text-center text-gray-400 py-10">
        <div class="text-4xl mb-2">✅</div>
        <p>Aucune commande active</p>
      </div>`;
      return;
    }
    $l.innerHTML = commandes.map(o => `
      <div class="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
        <div class="flex items-center justify-between mb-2">
          <span class="font-bold text-gray-800">
            ${o.table_id ? `Table #${o.table_id}` : 'Commande #' + o.id}
            ${o.guest_nom ? `<span class="font-normal text-gray-500">— ${o.guest_nom}</span>` : ''}
          </span>
          <span class="text-xs text-gray-400">${o.cree_le?.slice(11,16) || ''}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-sm font-bold text-gray-700">${Number(o.total_ttc || 0).toFixed(2)} MAD</span>
          <span class="px-2 py-0.5 rounded-full text-xs
            ${o.statut === 'ouverte' ? 'bg-blue-100 text-blue-700' : 'bg-yellow-100 text-yellow-700'}">
            ${o.statut}
          </span>
        </div>
      </div>
    `).join('');
  }

  // ── Drawer table ───────────────────────────────────────────────────────────
  async function ouvrirDrawer(table) {
    tableCourante = table;
    document.getElementById('drawer-titre').textContent =
      `Table ${table.numero}${table.zone ? ' — ' + table.zone : ''}`;

    const $drawer = document.getElementById('drawer');
    const $contenu = document.getElementById('drawer-contenu');
    $contenu.innerHTML = '<p class="text-gray-400 text-sm text-center py-4">Chargement…</p>';
    $drawer.classList.remove('hidden');

    try {
      // Charger les commandes actives sur cette table
      const data = await api(`/orders?table_id=${table.id}&statut=ouverte`);
      const commandes = data.orders || [];

      document.getElementById('drawer-sous-titre').textContent =
        commandes.length ? `${commandes.length} commande(s) active(s)` : 'Table libre';

      if (!commandes.length) {
        $contenu.innerHTML = `
          <div class="text-center py-8 text-gray-400">
            <div class="text-4xl mb-2">🪑</div>
            <p class="text-sm">Aucune commande sur cette table</p>
          </div>`;
        document.getElementById('drawer-pied').innerHTML = `
          <button id="btn-nouvelle-commande"
                  class="w-full py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700">
            + Nouvelle commande
          </button>`;
        document.getElementById('btn-nouvelle-commande').addEventListener('click', () => {
          fermerDrawer();
          ouvrirModalProduits(null);
        });
        return;
      }

      // Afficher les commandes avec leurs items
      const detailsHtml = await Promise.all(commandes.map(async o => {
        const det = await api(`/orders/${o.id}`);
        const items = det.order?.items || [];
        return `
          <div class="mb-4 pb-4 border-b border-gray-100 last:border-0">
            <div class="flex items-center justify-between mb-2">
              <span class="font-semibold text-gray-700">Commande #${o.id}
                ${o.guest_nom ? `<span class="font-normal text-gray-400 text-sm">— ${o.guest_nom}</span>` : ''}
              </span>
              <span class="text-xs text-gray-400">${o.cree_le?.slice(11,16) || ''}</span>
            </div>
            ${items.map(i => `
              <div class="flex items-center justify-between text-sm py-1">
                <span class="text-gray-700">${i.quantite}× ${i.nom || 'Article'}</span>
                <span class="text-gray-500">${(i.prix_unitaire * i.quantite).toFixed(2)} MAD</span>
              </div>
            `).join('')}
            <div class="flex items-center justify-between mt-2 pt-2 border-t border-gray-50">
              <span class="text-sm font-bold text-gray-800">${Number(o.total_ttc || 0).toFixed(2)} MAD</span>
              <button class="btn-ajouter-items px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-xs font-medium hover:bg-blue-100"
                      data-order-id="${o.id}">
                + Articles
              </button>
            </div>
          </div>`;
      }));

      $contenu.innerHTML = detailsHtml.join('');
      $contenu.querySelectorAll('.btn-ajouter-items').forEach(btn => {
        btn.addEventListener('click', () => {
          commandeCourante = commandes.find(c => c.id == btn.dataset.orderId);
          fermerDrawer();
          ouvrirModalProduits(commandeCourante);
        });
      });

      document.getElementById('drawer-pied').innerHTML = `
        <button id="btn-nouvelle-commande"
                class="flex-1 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700">
          + Autre commande
        </button>`;
      document.getElementById('btn-nouvelle-commande').addEventListener('click', () => {
        fermerDrawer();
        ouvrirModalProduits(null);
      });
    } catch (e) {
      $contenu.innerHTML = `<p class="text-red-500 text-sm text-center">${e.message}</p>`;
    }
  }

  function fermerDrawer() {
    document.getElementById('drawer').classList.add('hidden');
    tableCourante = null;
  }

  document.getElementById('btn-fermer-drawer').addEventListener('click', fermerDrawer);
  document.getElementById('drawer').addEventListener('click', e => {
    if (e.target === document.getElementById('drawer')) fermerDrawer();
  });

  // ── Modal ajouter produits ─────────────────────────────────────────────────
  function ouvrirModalProduits(commande) {
    commandeCourante = commande;
    panier = [];
    rendreFiltreCats();
    rendreProduits(null);
    rendrePanier();
    document.getElementById('modal-produits').classList.remove('hidden');
  }

  function fermerModalProduits() {
    document.getElementById('modal-produits').classList.add('hidden');
    panier = [];
    commandeCourante = null;
  }

  document.getElementById('btn-fermer-produits').addEventListener('click', fermerModalProduits);

  let catFiltreId = null;

  function rendreFiltreCats() {
    const $cats = document.getElementById('cats-filtre');
    $cats.innerHTML = `<button class="cat-btn flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition ${catFiltreId === null ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'}" data-id="">Tous</button>`
      + categories.map(c => `
        <button class="cat-btn flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition
                       ${catFiltreId == c.id ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'}"
                data-id="${c.id}"
                style="${catFiltreId == c.id && c.couleur ? `background:${c.couleur};color:#fff` : c.couleur ? '' : ''}">
          ${c.nom}
        </button>
      `).join('');

    $cats.querySelectorAll('.cat-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        catFiltreId = btn.dataset.id ? parseInt(btn.dataset.id) : null;
        rendreFiltreCats();
        rendreProduits(catFiltreId);
      });
    });
  }

  function rendreProduits(catId) {
    const $g = document.getElementById('grille-p-inner');
    const liste = catId ? produits.filter(p => p.category_id == catId) : produits;
    $g.innerHTML = liste.map(p => `
      <button class="btn-p bg-gray-50 border border-gray-200 rounded-xl p-3 text-left hover:bg-blue-50 hover:border-blue-300 transition"
              data-id="${p.id}">
        <p class="font-medium text-gray-800 text-sm leading-tight line-clamp-2">${p.nom}</p>
        <p class="text-green-700 font-bold text-sm mt-1">${Number(p.prix).toFixed(2)} MAD</p>
      </button>
    `).join('');

    $g.querySelectorAll('.btn-p').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = produits.find(x => x.id == btn.dataset.id);
        if (!p) return;
        const existant = panier.find(i => i.product.id === p.id);
        if (existant) {
          existant.quantite++;
        } else {
          panier.push({ product: p, quantite: 1 });
        }
        rendrePanier();
      });
    });
  }

  function rendrePanier() {
    const $items = document.getElementById('panier-items');
    const $total = document.getElementById('panier-total');
    const $btn   = document.getElementById('btn-envoyer-commande');

    if (!panier.length) {
      $items.innerHTML = '<span class="text-gray-400 text-xs">Aucun article sélectionné</span>';
      $total.textContent = '0,00 MAD';
      $btn.disabled = true;
      return;
    }

    $items.innerHTML = panier.map((i, idx) => `
      <div class="flex items-center justify-between py-0.5">
        <span class="text-xs">${i.quantite}× ${i.product.nom}</span>
        <div class="flex items-center gap-1">
          <span class="text-xs text-gray-500">${(i.product.prix * i.quantite).toFixed(2)}</span>
          <button class="btn-retirer text-red-400 text-xs px-1" data-idx="${idx}">✕</button>
        </div>
      </div>
    `).join('');

    $items.querySelectorAll('.btn-retirer').forEach(btn => {
      btn.addEventListener('click', () => {
        panier.splice(parseInt(btn.dataset.idx), 1);
        rendrePanier();
      });
    });

    const total = panier.reduce((s, i) => s + i.product.prix * i.quantite, 0);
    $total.textContent = total.toFixed(2) + ' MAD';
    $btn.disabled = false;
  }

  // Envoyer la commande (créer ou ajouter à une existante)
  document.getElementById('btn-envoyer-commande').addEventListener('click', async () => {
    if (!panier.length) return;
    const $btn = document.getElementById('btn-envoyer-commande');
    $btn.disabled = true;
    $btn.textContent = '…';

    try {
      let orderId = commandeCourante?.id;

      // Si pas de commande en cours → créer une nouvelle
      if (!orderId) {
        const newOrder = await api('/orders', {
          method: 'POST',
          body: {
            table_id: tableCourante?.id || null,
            source:   'serveur',
          },
        });
        orderId = newOrder.order.id;
      }

      // Ajouter chaque article
      for (const item of panier) {
        await api(`/orders/${orderId}/items`, {
          method: 'POST',
          body: { product_id: item.product.id, quantite: item.quantite },
        });
      }

      fermerModalProduits();
      await chargerTables(); // Rafraîchir les statuts
    } catch (e) {
      alert('Erreur : ' + e.message);
      $btn.disabled = false;
      $btn.textContent = 'Envoyer →';
    }
  });

  // ── WebSocket — mises à jour en temps réel ─────────────────────────────────
  function connecterWS() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws    = new WebSocket(`${proto}://${location.host}`);

    ws.addEventListener('open', () => {
      document.getElementById('ws-dot').classList.replace('bg-gray-500', 'bg-green-400');
      const token = localStorage.getItem('token');
      if (token) ws.send(JSON.stringify({ type: 'auth', token }));
    });

    ws.addEventListener('close', () => {
      document.getElementById('ws-dot').classList.replace('bg-green-400', 'bg-gray-500');
      setTimeout(connecterWS, 3000);
    });

    ws.addEventListener('message', ({ data }) => {
      try {
        const { type } = JSON.parse(data);
        // Rafraîchir les tables sur tout événement KDS
        if (type?.startsWith('kds:')) chargerTables();
      } catch (_) { /* ignoré */ }
    });
  }

  // ── Lancement ──────────────────────────────────────────────────────────────
  init().then(() => connecterWS());

})();
