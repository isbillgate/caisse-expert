/**
 * menu-client.js — Interface QR pour les clients (Phase 4)
 *
 * Parcours utilisateur :
 *  1. Le client scanne le QR code sur la table → /menu/<token>
 *  2. Cette page charge le menu depuis /api/menu/<token> (public, sans auth)
 *  3. Le client ajoute des articles, confirme son prénom, envoie
 *  4. La commande est créée côté serveur → broadcastée via WebSocket à la cuisine
 */
(function () {

  // ── Extraire le token depuis l'URL (/menu/<token>) ─────────────────────────
  const token = location.pathname.replace(/^\/menu\//, '').split('/')[0];

  if (!token) {
    afficherErreur('Token manquant dans l\'URL');
    return;
  }

  // ── État local ─────────────────────────────────────────────────────────────
  let panier    = []; // [{product, quantite}]
  let tableInfo = null;

  // ── Chargement du menu ─────────────────────────────────────────────────────
  fetch(`/api/menu/${token}`)
    .then(r => r.json())
    .then(data => {
      if (data.error) {
        afficherErreur(data.error);
        return;
      }
      tableInfo = data.table;
      construireMenu(data.categories, data.products, data.table);
    })
    .catch(() => afficherErreur('Impossible de charger le menu. Vérifiez votre connexion.'));

  // ── Construire la page de menu ─────────────────────────────────────────────
  function construireMenu(categories, products, table) {
    // Mettre à jour le header
    // Le nom du commerce sera chargé séparément si besoin
    document.getElementById('header-table').textContent =
      `Table ${table.numero}${table.zone ? ' — ' + table.zone : ''}`;

    // Masquer le skeleton, afficher le contenu
    document.getElementById('skeleton').classList.add('hidden');
    document.getElementById('contenu-menu').classList.remove('hidden');

    // ── Onglets catégories ──
    const $tabs = document.getElementById('cats-tabs');
    $tabs.innerHTML = categories.map((c, idx) => `
      <button class="cat-tab flex-shrink-0 px-4 py-1.5 rounded-full text-sm font-medium transition
                     ${idx === 0 ? 'active bg-blue-800 text-white' : 'bg-gray-100 text-gray-600'}"
              data-id="${c.id}"
              onclick="document.getElementById('cat-section-${c.id}').scrollIntoView({behavior:'smooth', block:'start'})">
        ${c.nom}
      </button>
    `).join('');

    // Observer les sections pour mettre l'onglet actif en evidence
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const catId = entry.target.dataset.catId;
          document.querySelectorAll('.cat-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.id === catId);
            t.classList.toggle('bg-blue-800', t.dataset.id === catId);
            t.classList.toggle('text-white', t.dataset.id === catId);
            t.classList.toggle('bg-gray-100', t.dataset.id !== catId);
            t.classList.toggle('text-gray-600', t.dataset.id !== catId);
          });
        }
      });
    }, { rootMargin: '-56px 0px -60% 0px' });

    // ── Sections produits par catégorie ──
    const $sections = document.getElementById('sections-menu');
    $sections.innerHTML = categories.map(c => {
      const prodsCat = products.filter(p => p.category_id === c.id);
      if (!prodsCat.length) return '';

      return `
        <section id="cat-section-${c.id}" data-cat-id="${c.id}" class="mb-8">
          <h2 class="text-lg font-bold text-gray-800 mb-3 flex items-center gap-2">
            ${c.couleur ? `<span class="w-3 h-3 rounded-full inline-block" style="background:${c.couleur}"></span>` : ''}
            ${c.nom}
          </h2>
          <div class="grid grid-cols-2 gap-3">
            ${prodsCat.map(p => `
              <button class="card-produit btn-p bg-white rounded-xl p-3 shadow-sm border border-gray-100
                             text-left hover:shadow-md hover:border-blue-200 transition"
                      data-id="${p.id}">
                <p class="font-semibold text-gray-800 text-sm leading-tight mb-1 line-clamp-2">${p.nom}</p>
                ${p.description ? `<p class="text-gray-400 text-xs mb-1 line-clamp-1">${p.description}</p>` : ''}
                <p class="text-blue-700 font-bold text-sm">${Number(p.prix).toFixed(2)} MAD</p>
              </button>
            `).join('')}
          </div>
        </section>`;
    }).join('');

    // Observer les sections pour les onglets
    document.querySelectorAll('#sections-menu section').forEach(s => observer.observe(s));

    // Attacher les clics sur les produits
    document.querySelectorAll('.btn-p').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = products.find(x => x.id == btn.dataset.id);
        if (!p) return;
        ajouterAuPanier(p);
      });
    });
  }

  // ── Gestion du panier ──────────────────────────────────────────────────────
  function ajouterAuPanier(product) {
    const existant = panier.find(i => i.product.id === product.id);
    if (existant) {
      existant.quantite++;
    } else {
      panier.push({ product, quantite: 1 });
    }
    mettreAJourFAB();
    // Mini feedback visuel
    afficherToast(`${product.nom} ajouté !`);
  }

  function supprimerDuPanier(idx) {
    panier.splice(idx, 1);
    mettreAJourFAB();
    rendrePanierDrawer();
  }

  function modifierQuantite(idx, delta) {
    panier[idx].quantite += delta;
    if (panier[idx].quantite <= 0) {
      panier.splice(idx, 1);
    }
    mettreAJourFAB();
    rendrePanierDrawer();
  }

  function totalPanier() {
    return panier.reduce((s, i) => s + i.product.prix * i.quantite, 0);
  }

  function nbArticles() {
    return panier.reduce((s, i) => s + i.quantite, 0);
  }

  function mettreAJourFAB() {
    const $fab   = document.getElementById('panier-fab');
    const $badge = document.getElementById('header-panier-badge');
    const nb     = nbArticles();

    if (!nb) {
      $fab.classList.add('hidden');
      $badge.classList.add('hidden');
      return;
    }

    $fab.classList.remove('hidden');
    $badge.classList.remove('hidden');
    document.getElementById('fab-nb').textContent     = `${nb} article${nb > 1 ? 's' : ''}`;
    document.getElementById('fab-total').textContent  = totalPanier().toFixed(2) + ' MAD';
    document.getElementById('header-nb-articles').textContent = nb;
  }

  // ── Drawer panier ──────────────────────────────────────────────────────────
  document.getElementById('panier-fab').addEventListener('click', ouvrirDrawerPanier);
  document.getElementById('btn-fermer-panier').addEventListener('click', fermerDrawerPanier);
  document.getElementById('drawer-panier').addEventListener('click', e => {
    if (e.target === document.getElementById('drawer-panier')) fermerDrawerPanier();
  });

  function ouvrirDrawerPanier() {
    rendrePanierDrawer();
    document.getElementById('drawer-panier').classList.remove('hidden');
  }

  function fermerDrawerPanier() {
    document.getElementById('drawer-panier').classList.add('hidden');
  }

  function rendrePanierDrawer() {
    const $liste = document.getElementById('liste-panier');
    const $total = document.getElementById('panier-total');

    if (!panier.length) {
      $liste.innerHTML = `<div class="text-center text-gray-400 py-8">
        <div class="text-4xl mb-2">🛒</div>
        <p class="text-sm">Votre panier est vide</p>
      </div>`;
      $total.textContent = '0,00 MAD';
      return;
    }

    $liste.innerHTML = panier.map((item, idx) => `
      <div class="flex items-center gap-3 py-3 border-b border-gray-50 last:border-0">
        <div class="flex-1">
          <p class="font-medium text-gray-800 text-sm">${item.product.nom}</p>
          <p class="text-blue-700 text-sm font-bold">${(item.product.prix * item.quantite).toFixed(2)} MAD</p>
        </div>
        <div class="flex items-center gap-2">
          <button class="btn-moins w-7 h-7 rounded-full bg-gray-100 text-gray-700 flex items-center justify-center hover:bg-red-100 hover:text-red-600"
                  data-idx="${idx}">−</button>
          <span class="font-bold text-gray-800 w-6 text-center">${item.quantite}</span>
          <button class="btn-plus w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center hover:bg-blue-200"
                  data-idx="${idx}">+</button>
        </div>
      </div>
    `).join('');

    $liste.querySelectorAll('.btn-moins').forEach(btn => {
      btn.addEventListener('click', () => modifierQuantite(parseInt(btn.dataset.idx), -1));
    });
    $liste.querySelectorAll('.btn-plus').forEach(btn => {
      btn.addEventListener('click', () => modifierQuantite(parseInt(btn.dataset.idx), +1));
    });

    $total.textContent = totalPanier().toFixed(2) + ' MAD';
  }

  // ── Modal confirmation commande ────────────────────────────────────────────
  document.getElementById('btn-valider-panier').addEventListener('click', () => {
    if (!panier.length) return;
    fermerDrawerPanier();
    document.getElementById('modal-erreur').classList.add('hidden');
    document.getElementById('input-prenom').value = '';
    document.getElementById('input-notes').value  = '';
    document.getElementById('modal-commande').classList.remove('hidden');
    setTimeout(() => document.getElementById('input-prenom').focus(), 100);
  });

  document.getElementById('btn-annuler-commande').addEventListener('click', () => {
    document.getElementById('modal-commande').classList.add('hidden');
  });

  document.getElementById('btn-confirmer-commande').addEventListener('click', async () => {
    const prenom = document.getElementById('input-prenom').value.trim();
    const notes  = document.getElementById('input-notes').value.trim();
    const $err   = document.getElementById('modal-erreur');

    if (!prenom) {
      $err.textContent = 'Veuillez indiquer votre prénom';
      $err.classList.remove('hidden');
      return;
    }

    const $btn = document.getElementById('btn-confirmer-commande');
    $btn.disabled   = true;
    $btn.textContent = '…';
    $err.classList.add('hidden');

    try {
      const body = {
        guest_nom: prenom,
        notes:     notes || null,
        items:     panier.map(i => ({
          product_id: i.product.id,
          quantite:   i.quantite,
        })),
      };

      const resp = await fetch(`/api/menu/${token}/commander`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
      const data = await resp.json();

      if (!resp.ok) {
        $err.textContent = data.error || 'Erreur lors de la commande';
        $err.classList.remove('hidden');
        $btn.disabled   = false;
        $btn.textContent = 'Envoyer 🎉';
        return;
      }

      // Succès !
      document.getElementById('modal-commande').classList.add('hidden');
      document.getElementById('msg-confirmation').textContent = data.message || 'Votre commande est bien prise en compte !';
      document.getElementById('ecran-confirmation').classList.remove('hidden');
      panier = [];
      mettreAJourFAB();
    } catch (e) {
      $err.textContent = 'Erreur réseau. Vérifiez votre connexion.';
      $err.classList.remove('hidden');
      $btn.disabled   = false;
      $btn.textContent = 'Envoyer 🎉';
    }
  });

  // Commander encore → cacher l'écran de confirmation
  document.getElementById('btn-commander-encore').addEventListener('click', () => {
    document.getElementById('ecran-confirmation').classList.add('hidden');
  });

  // ── Helpers ────────────────────────────────────────────────────────────────
  function afficherErreur(msg) {
    document.getElementById('skeleton').classList.add('hidden');
    document.getElementById('msg-erreur').textContent = msg;
    document.getElementById('ecran-erreur').classList.remove('hidden');
  }

  // Toast simple non-bloquant
  function afficherToast(msg) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.className = 'fixed bottom-28 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-sm px-4 py-2 rounded-full shadow-lg z-50 pointer-events-none';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }

  // ── PWA : enregistrement du service worker ─────────────────────────────────
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/js/sw.js').catch(() => {});
  }

})();
