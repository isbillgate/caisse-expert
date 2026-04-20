/**
 * ============================================================================
 *  routes/orders.js — Commandes, items, paiement et KDS (Phase 3)
 * ============================================================================
 *
 *  Endpoints Phase 2 :
 *    GET    /api/orders                         Liste filtrée
 *    POST   /api/orders                         Créer une commande vide
 *    GET    /api/orders/:id                     Détail commande + items + paiements
 *    POST   /api/orders/:id/items               Ajouter un article
 *    PUT    /api/orders/:id/items/:itemId        Modifier la quantité
 *    DELETE /api/orders/:id/items/:itemId        Supprimer un article
 *    POST   /api/orders/:id/payer               PAYER (transaction critique)
 *    POST   /api/orders/:id/annuler             Annuler (jamais de DELETE)
 *
 *  Nouveaux endpoints Phase 3 (KDS) :
 *    GET    /api/orders/kds                     Commandes en cours pour la cuisine
 *    PATCH  /api/orders/:id/items/:itemId/statut Mettre à jour statut item KDS
 *
 *  RÈGLE FISCALE : les commandes ayant un ticket_numero ne peuvent jamais
 *  être supprimées. L'annulation change seulement le statut à 'annulee'.
 *
 *  Phase 3 — Événements WebSocket émis :
 *    kds:nouvelle_commande  — item ajouté (cuisine doit voir)
 *    kds:item_mis_a_jour    — quantité ou statut d'un item changé
 *    kds:item_supprime      — item supprimé
 *    kds:commande_payee     — commande finalisée
 *    kds:commande_annulee   — commande annulée
 * ============================================================================
 */

const express = require('express');
const { db, journaliser } = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole   = require('../middleware/role');
const { calculerTotaux } = require('../utils/totaux');
const { diffuser }  = require('../ws/index');   // WebSocket Phase 3
const { evaluerPromo } = require('./promos');   // Phase 6 : validation codes promo

const router = express.Router();
router.use(authMiddleware);

// Rôles ayant accès aux commandes (cuisine ne crée pas de commandes)
const ROLES_CAISSE = ['caissier', 'serveur', 'gerant', 'admin'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Recharge une commande simple depuis la BDD. */
function chargerCommande(id) {
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
}

/** Recalcule et met à jour les totaux d'une commande. */
function mettreAJourTotaux(orderId) {
  const { taux_tva } = db.prepare('SELECT taux_tva FROM business WHERE id = 1').get();
  const items = db.prepare(
    'SELECT prix_unitaire, quantite FROM order_items WHERE order_id = ?'
  ).all(orderId);
  const { total_ht, total_tva, total_ttc } = calculerTotaux(items, taux_tva);
  db.prepare(
    'UPDATE orders SET total_ht = ?, total_tva = ?, total_ttc = ? WHERE id = ?'
  ).run(total_ht, total_tva, total_ttc, orderId);
  return { total_ht, total_tva, total_ttc };
}

/**
 * Applique une remise en MAD sur les totaux d'une commande.
 * La remise réduit le total TTC (et recalcule HT/TVA proportionnellement).
 */
function appliquerRemiseTotaux(orderId, remiseMontant) {
  const { taux_tva } = db.prepare('SELECT taux_tva FROM business WHERE id = 1').get();
  const items = db.prepare(
    'SELECT prix_unitaire, quantite FROM order_items WHERE order_id = ?'
  ).all(orderId);
  const totaux = calculerTotaux(items, taux_tva);

  // Total TTC après remise, plancher à 0
  const ttc_net = Math.max(0, Math.round((totaux.total_ttc - remiseMontant) * 100) / 100);
  const ht_net  = Math.round((ttc_net / (1 + taux_tva / 100)) * 100) / 100;
  const tva_net = Math.round((ttc_net - ht_net) * 100) / 100;

  db.prepare(
    'UPDATE orders SET total_ht = ?, total_tva = ?, total_ttc = ? WHERE id = ?'
  ).run(ht_net, tva_net, ttc_net, orderId);
}

/** Retourne la commande complète avec ses items (avec nom produit) et paiements. */
function detailComplet(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const items = db.prepare(`
    SELECT oi.*, COALESCE(oi.nom, p.nom, 'Article') AS nom, p.code_barre
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
    ORDER BY oi.id ASC
  `).all(orderId);
  const payments = db.prepare(
    'SELECT * FROM payments WHERE order_id = ? ORDER BY id ASC'
  ).all(orderId);
  return { order, items, payments };
}

// ---------------------------------------------------------------------------
// GET /api/orders/kds — commandes en cours pour l'écran cuisine (Phase 3)
// IMPORTANT : cette route DOIT être avant /:id pour ne pas être capturée
// ---------------------------------------------------------------------------
router.get('/kds', requireRole('cuisine', ...ROLES_CAISSE), (req, res) => {
  // Retourner toutes les commandes ouvertes ou envoyées à la cuisine
  const orders = db.prepare(`
    SELECT o.id, o.cree_le, o.type, o.notes, o.statut,
           u.prenom || ' ' || u.nom AS caissier_nom
    FROM orders o
    LEFT JOIN users u ON u.id = o.user_id
    WHERE o.statut IN ('ouverte', 'envoyee', 'prete')
    ORDER BY o.cree_le ASC
  `).all();

  const resultat = orders.map(o => {
    const items = db.prepare(`
      SELECT oi.id, oi.quantite, oi.statut, oi.notes,
             COALESCE(oi.nom, p.nom, 'Article') AS nom,
             cat.nom AS categorie_nom,
             cat.couleur AS categorie_couleur
      FROM order_items oi
      LEFT JOIN products p  ON p.id  = oi.product_id
      LEFT JOIN categories cat ON cat.id = p.category_id
      WHERE oi.order_id = ?
      ORDER BY oi.id ASC
    `).all(o.id);
    return { ...o, items };
  });

  res.json({ orders: resultat });
});

// ---------------------------------------------------------------------------
// GET /api/orders
// ---------------------------------------------------------------------------
router.get('/', requireRole(...ROLES_CAISSE), (req, res) => {
  const conditions = [];
  const params = [];

  if (req.query.statut) {
    conditions.push('o.statut = ?');
    params.push(req.query.statut);
  }
  if (req.query.date) {
    conditions.push("date(o.cree_le) = ?");
    params.push(req.query.date);
  }
  // Phase 4 : filtre par table (ex: /api/orders?table_id=3&statut=ouverte)
  if (req.query.table_id) {
    conditions.push('o.table_id = ?');
    params.push(parseInt(req.query.table_id, 10));
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const orders = db.prepare(`
    SELECT o.*,
      (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS nb_articles
    FROM orders o
    ${where}
    ORDER BY o.cree_le DESC
    LIMIT 200
  `).all(...params);
  res.json({ orders });
});

// ---------------------------------------------------------------------------
// POST /api/orders — créer une commande vide
// Phase 4 : accepte table_id et source ('caisse', 'serveur')
// ---------------------------------------------------------------------------
router.post('/', requireRole(...ROLES_CAISSE), (req, res) => {
  const type = req.body?.type || 'sur_place';
  const TYPES_VALIDES = ['sur_place', 'emporter', 'livraison'];
  if (!TYPES_VALIDES.includes(type)) {
    return res.status(400).json({ error: 'Type de commande invalide' });
  }

  // source : d'où vient la commande (caisse, serveur, qr)
  const source   = ['caisse', 'serveur', 'qr'].includes(req.body?.source)
    ? req.body.source : 'caisse';
  // table_id optionnel
  const tableId  = req.body?.table_id ? parseInt(req.body.table_id, 10) || null : null;

  const result = db.prepare(
    "INSERT INTO orders (user_id, type, notes, statut, source, table_id) VALUES (?, ?, ?, 'ouverte', ?, ?)"
  ).run(req.user.id, type, req.body?.notes || null, source, tableId);

  // Si table_id fourni, mettre la table en "occupee"
  if (tableId) {
    db.prepare("UPDATE tables SET statut = 'occupee' WHERE id = ?").run(tableId);
  }

  const order = chargerCommande(result.lastInsertRowid);
  res.status(201).json({ order });
});

// ---------------------------------------------------------------------------
// GET /api/orders/:id — détail complet
// ---------------------------------------------------------------------------
router.get('/:id', requireRole(...ROLES_CAISSE), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const order = chargerCommande(id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  res.json(detailComplet(id));
});

// ---------------------------------------------------------------------------
// POST /api/orders/:id/items — ajouter ou incrémenter un article
// Phase 3 : snapshot du nom produit + broadcast WS vers cuisine
// ---------------------------------------------------------------------------
router.post('/:id/items', requireRole(...ROLES_CAISSE), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const order = chargerCommande(orderId);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut !== 'ouverte') {
    return res.status(409).json({ error: 'Cette commande n\'est plus modifiable (statut : ' + order.statut + ')' });
  }

  const { product_id, quantite = 1, notes = '' } = req.body || {};
  if (!product_id) return res.status(400).json({ error: 'product_id obligatoire' });

  const produit = db.prepare('SELECT * FROM products WHERE id = ? AND actif = 1').get(product_id);
  if (!produit) return res.status(400).json({ error: 'Produit introuvable ou inactif' });

  const qte = parseFloat(quantite);
  if (!Number.isFinite(qte) || qte <= 0) {
    return res.status(400).json({ error: 'Quantité invalide (doit être > 0)' });
  }

  const ajouterItem = db.transaction(() => {
    const existant = db.prepare(
      'SELECT id, quantite FROM order_items WHERE order_id = ? AND product_id = ?'
    ).get(orderId, product_id);

    if (existant) {
      db.prepare('UPDATE order_items SET quantite = quantite + ? WHERE id = ?')
        .run(qte, existant.id);
    } else {
      // Phase 3 : on snapshotte aussi le nom du produit pour l'historique
      db.prepare(
        'INSERT INTO order_items (order_id, product_id, quantite, prix_unitaire, notes, nom, statut) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(orderId, product_id, qte, produit.prix, notes || null, produit.nom, 'attente');
    }
    mettreAJourTotaux(orderId);
  });

  ajouterItem();

  const detail = detailComplet(orderId);

  // Phase 3 — Broadcast WS : notifie la cuisine qu'un item a été ajouté
  diffuser('kds:nouvelle_commande', {
    order_id:  orderId,
    order:     detail.order,
    items:     detail.items,
  });

  res.json(detail);
});

// ---------------------------------------------------------------------------
// PUT /api/orders/:id/items/:itemId — modifier la quantité
// ---------------------------------------------------------------------------
router.put('/:id/items/:itemId', requireRole(...ROLES_CAISSE), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const itemId  = parseInt(req.params.itemId, 10);

  const order = chargerCommande(orderId);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut !== 'ouverte') {
    return res.status(409).json({ error: 'Commande non modifiable' });
  }

  const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(itemId, orderId);
  if (!item) return res.status(404).json({ error: 'Article introuvable' });

  const qte = parseFloat(req.body?.quantite);
  if (!Number.isFinite(qte) || qte <= 0) {
    return res.status(400).json({ error: 'Quantité invalide (doit être >= 1)' });
  }

  db.transaction(() => {
    db.prepare('UPDATE order_items SET quantite = ? WHERE id = ?').run(qte, itemId);
    mettreAJourTotaux(orderId);
  })();

  const detail = detailComplet(orderId);

  // Broadcast WS : mise à jour d'item
  diffuser('kds:item_mis_a_jour', { order_id: orderId, items: detail.items });

  res.json(detail);
});

// ---------------------------------------------------------------------------
// DELETE /api/orders/:id/items/:itemId — supprimer un article
// ---------------------------------------------------------------------------
router.delete('/:id/items/:itemId', requireRole(...ROLES_CAISSE), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const itemId  = parseInt(req.params.itemId, 10);

  const order = chargerCommande(orderId);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut !== 'ouverte') {
    return res.status(409).json({ error: 'Commande non modifiable' });
  }

  const item = db.prepare('SELECT id FROM order_items WHERE id = ? AND order_id = ?').get(itemId, orderId);
  if (!item) return res.status(404).json({ error: 'Article introuvable' });

  db.transaction(() => {
    db.prepare('DELETE FROM order_items WHERE id = ?').run(itemId);
    mettreAJourTotaux(orderId);
  })();

  const detail = detailComplet(orderId);

  // Broadcast WS : suppression d'item
  diffuser('kds:item_supprime', { order_id: orderId, item_id: itemId, items: detail.items });

  res.json(detail);
});

// ---------------------------------------------------------------------------
// PATCH /api/orders/:id/items/:itemId/statut — KDS : changer le statut d'un item
// Statuts valides : attente → en_preparation → pret → servi
// ---------------------------------------------------------------------------
router.patch('/:id/items/:itemId/statut', requireRole('cuisine', ...ROLES_CAISSE), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const itemId  = parseInt(req.params.itemId, 10);

  const STATUTS = ['attente', 'en_preparation', 'pret', 'servi'];
  const nouveauStatut = req.body?.statut;

  if (!STATUTS.includes(nouveauStatut)) {
    return res.status(400).json({
      error: `Statut invalide. Valeurs : ${STATUTS.join(', ')}`,
    });
  }

  const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(itemId, orderId);
  if (!item) return res.status(404).json({ error: 'Article introuvable' });

  db.prepare('UPDATE order_items SET statut = ? WHERE id = ?').run(nouveauStatut, itemId);

  const itemMaj = db.prepare(`
    SELECT oi.*, COALESCE(oi.nom, p.nom, 'Article') AS nom
    FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.id = ?
  `).get(itemId);

  // Broadcast WS : la caisse/serveur peut voir que l'item est prêt
  diffuser('kds:item_mis_a_jour', {
    order_id: orderId,
    item:     itemMaj,
    statut:   nouveauStatut,
  });

  res.json({ success: true, item: itemMaj });
});

// ---------------------------------------------------------------------------
// POST /api/orders/:id/client — rattacher / détacher un client (Phase 6)
// Body : { client_id: 12 }  ou  { client_id: null } pour détacher
// ---------------------------------------------------------------------------
router.post('/:id/client', requireRole(...ROLES_CAISSE), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const order = chargerCommande(orderId);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut !== 'ouverte') {
    return res.status(409).json({ error: 'Commande non modifiable' });
  }

  const clientId = req.body?.client_id ? parseInt(req.body.client_id, 10) || null : null;

  // Si on rattache, vérifier que le client existe
  if (clientId) {
    const client = db.prepare('SELECT id FROM clients WHERE id = ? AND actif = 1').get(clientId);
    if (!client) return res.status(404).json({ error: 'Client introuvable' });
  }

  db.prepare('UPDATE orders SET client_id = ? WHERE id = ?').run(clientId, orderId);

  const orderMaj = chargerCommande(orderId);
  // Si client rattaché, retourner aussi le nom
  let clientInfo = null;
  if (clientId) {
    clientInfo = db.prepare(
      'SELECT id, nom, prenom, telephone, points FROM clients WHERE id = ?'
    ).get(clientId);
  }
  res.json({ order: orderMaj, client: clientInfo });
});

// ---------------------------------------------------------------------------
// POST /api/orders/:id/remise — appliquer une remise ou un code promo (Phase 6)
// Body : { type: 'manuelle', montant: 10, motif: 'Geste commercial' }
//     ou { type: 'promo', code: 'PROMO20' }
//     ou { type: 'effacer' } pour supprimer la remise
// ---------------------------------------------------------------------------
router.post('/:id/remise', requireRole('caissier', 'gerant', 'admin'), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const order = chargerCommande(orderId);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut !== 'ouverte') {
    return res.status(409).json({ error: 'Commande non modifiable' });
  }

  const typeRemise = req.body?.type;

  if (typeRemise === 'effacer') {
    // Supprimer toute remise en cours
    db.prepare(`
      UPDATE orders SET
        remise_montant = 0, remise_pourcent = 0,
        remise_motif = NULL, promo_code = NULL
      WHERE id = ?
    `).run(orderId);
    // Recalculer totaux sans remise
    mettreAJourTotaux(orderId);
    return res.json(detailComplet(orderId));
  }

  if (typeRemise === 'manuelle') {
    // Remise manuelle en MAD
    const montantRemise = parseFloat(req.body?.montant);
    if (!Number.isFinite(montantRemise) || montantRemise < 0) {
      return res.status(400).json({ error: 'montant invalide' });
    }
    if (montantRemise > order.total_ttc) {
      return res.status(400).json({ error: 'La remise ne peut pas dépasser le total' });
    }
    const motif = req.body?.motif || 'Remise manuelle';

    db.prepare(`
      UPDATE orders SET
        remise_montant = ?, remise_pourcent = 0,
        remise_motif = ?, promo_code = NULL
      WHERE id = ?
    `).run(montantRemise, motif, orderId);

    // Appliquer la remise sur total_ttc
    appliquerRemiseTotaux(orderId, montantRemise);
    return res.json(detailComplet(orderId));
  }

  if (typeRemise === 'promo') {
    const code = (req.body?.code || '').trim();
    if (!code) return res.status(400).json({ error: 'code obligatoire' });

    // Valider le code avec le total actuel
    const resultat = evaluerPromo(code, order.total_ttc);
    if (!resultat.valide) {
      return res.status(400).json({ error: resultat.raison });
    }

    db.prepare(`
      UPDATE orders SET
        remise_montant  = ?,
        remise_pourcent = ?,
        remise_motif    = ?,
        promo_code      = ?
      WHERE id = ?
    `).run(
      resultat.remise_montant,
      resultat.promo.type === 'pourcent' ? resultat.promo.valeur : 0,
      resultat.libelle,
      resultat.promo.code,
      orderId
    );

    // Appliquer la remise sur total_ttc
    appliquerRemiseTotaux(orderId, resultat.remise_montant);
    return res.json({ ...detailComplet(orderId), remise_montant: resultat.remise_montant });
  }

  res.status(400).json({ error: 'type invalide (manuelle, promo, ou effacer)' });
});

// ---------------------------------------------------------------------------
// POST /api/orders/:id/payer — TRANSACTION FISCALE CRITIQUE
// ---------------------------------------------------------------------------
router.post('/:id/payer', requireRole('caissier', 'gerant', 'admin'), async (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const order = chargerCommande(orderId);

  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut !== 'ouverte') {
    return res.status(409).json({
      error: `Cette commande ne peut pas être payée (statut : ${order.statut})`,
      code: 'wrong_status',
    });
  }

  const nbItems = db.prepare(
    'SELECT COUNT(*) AS n FROM order_items WHERE order_id = ?'
  ).get(orderId).n;
  if (nbItems === 0) {
    return res.status(400).json({ error: 'Impossible de payer une commande vide', code: 'empty_order' });
  }

  const shift = db.prepare(
    'SELECT id FROM shifts WHERE user_id = ? AND fermeture IS NULL'
  ).get(req.user.id);
  if (!shift) {
    return res.status(403).json({
      error: 'Aucune session de caisse ouverte. Ouvrez la caisse avant d\'encaisser.',
      code: 'no_shift',
    });
  }

  const paiements = req.body?.paiements;
  if (!Array.isArray(paiements) || paiements.length === 0) {
    return res.status(400).json({ error: 'Au moins un paiement est requis' });
  }
  const MODES_VALIDES = ['especes', 'carte', 'cheque', 'virement', 'autre'];
  for (const p of paiements) {
    if (!MODES_VALIDES.includes(p.mode)) {
      return res.status(400).json({ error: `Mode de paiement invalide : ${p.mode}` });
    }
    if (!Number.isFinite(parseFloat(p.montant)) || parseFloat(p.montant) < 0) {
      return res.status(400).json({ error: 'Montant de paiement invalide' });
    }
  }

  let orderFinalise;
  try {
    orderFinalise = db.transaction(() => {
      const { taux_tva } = db.prepare('SELECT taux_tva FROM business WHERE id = 1').get();
      const items = db.prepare(
        'SELECT prix_unitaire, quantite FROM order_items WHERE order_id = ?'
      ).all(orderId);
      const totauxBruts = calculerTotaux(items, taux_tva);

      // Phase 6 — lire la remise éventuelle stockée sur la commande
      const remiseData = db.prepare(
        'SELECT remise_montant FROM orders WHERE id = ?'
      ).get(orderId);
      const remise = Math.max(0, parseFloat(remiseData?.remise_montant) || 0);

      // Total net après remise (source de vérité finale)
      const total_ttc = Math.max(0, Math.round((totauxBruts.total_ttc - remise) * 100) / 100);
      const total_ht  = Math.round((total_ttc / (1 + taux_tva / 100)) * 100) / 100;
      const total_tva = Math.round((total_ttc - total_ht) * 100) / 100;

      const totalPaye = paiements.reduce((s, p) => s + parseFloat(p.montant), 0);
      if (Math.round(totalPaye * 100) < Math.round(total_ttc * 100)) {
        throw Object.assign(new Error('Montant insuffisant'), {
          statusCode: 400,
          code: 'insufficient_payment',
          manque: Math.round((total_ttc - totalPaye) * 100) / 100,
        });
      }

      // Incrémenter le compteur fiscal (ATOMIQUE dans la transaction)
      db.prepare('UPDATE business SET ticket_compteur = ticket_compteur + 1 WHERE id = 1').run();
      const { ticket_compteur } = db.prepare('SELECT ticket_compteur FROM business WHERE id = 1').get();

      db.prepare(`
        UPDATE orders SET
          statut        = 'payee',
          ticket_numero = ?,
          total_ht      = ?,
          total_tva     = ?,
          total_ttc     = ?,
          paye_le       = datetime('now')
        WHERE id = ?
      `).run(ticket_compteur, total_ht, total_tva, total_ttc, orderId);

      const insererPaiement = db.prepare(
        'INSERT INTO payments (order_id, mode, montant) VALUES (?, ?, ?)'
      );
      for (const p of paiements) {
        insererPaiement.run(orderId, p.mode, parseFloat(p.montant));
      }

      // Marquer tous les items comme servis (ils sont payés)
      db.prepare("UPDATE order_items SET statut = 'servi' WHERE order_id = ?").run(orderId);

      // Phase 5 : décrémenter le stock de chaque produit vendu
      // On relit les items avec product_id pour la mise à jour du stock
      const itemsStock = db.prepare(
        'SELECT product_id, quantite FROM order_items WHERE order_id = ?'
      ).all(orderId);
      const decrementeStock = db.prepare(
        'UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?'
      );
      const logMouvement = db.prepare(`
        INSERT INTO stock_movements (product_id, type, quantite, motif, user_id)
        VALUES (?, 'vente', ?, ?, ?)
      `);
      for (const it of itemsStock) {
        decrementeStock.run(it.quantite, it.product_id);
        logMouvement.run(it.product_id, it.quantite,
          `Ticket #${ticket_compteur}`, req.user.id);
      }

      // Phase 6 — Créditer les points fidélité si client rattaché
      // Règle : 1 point = 1 MAD TTC payé (arrondi au centième)
      const orderDetails = db.prepare('SELECT client_id, promo_code FROM orders WHERE id = ?').get(orderId);
      let pointsGagnes = 0;
      if (orderDetails.client_id) {
        pointsGagnes = Math.round(total_ttc * 100) / 100; // 1 pt / MAD
        db.prepare(
          'UPDATE clients SET points = points + ? WHERE id = ?'
        ).run(pointsGagnes, orderDetails.client_id);
        db.prepare(
          'UPDATE orders SET points_gagnes = ? WHERE id = ?'
        ).run(pointsGagnes, orderId);
      }

      // Phase 6 — Incrémenter le compteur d'utilisations du code promo
      if (orderDetails.promo_code) {
        db.prepare(
          'UPDATE promos SET utilisations = utilisations + 1 WHERE code = ?'
        ).run(orderDetails.promo_code);
      }

      db.prepare(
        "INSERT INTO activity_logs (user_id, action, details) VALUES (?, 'paiement', ?)"
      ).run(req.user.id, JSON.stringify({ order_id: orderId, ticket_numero: ticket_compteur, total_ttc }));

      return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    })();
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code, manque: err.manque });
    }
    console.error('[orders/payer]', err);
    return res.status(500).json({ error: 'Erreur lors du paiement' });
  }

  const montantEspeces = paiements
    .filter(p => p.mode === 'especes')
    .reduce((s, p) => s + parseFloat(p.montant), 0);
  const rendu_monnaie = Math.max(0, Math.round((montantEspeces - orderFinalise.total_ttc) * 100) / 100);

  // Phase 3 — Broadcast WS : commande payée (cuisine peut archiver)
  diffuser('kds:commande_payee', {
    order_id:      orderId,
    ticket_numero: orderFinalise.ticket_numero,
    total_ttc:     orderFinalise.total_ttc,
  });

  res.json({
    order:         orderFinalise,
    ticket_numero: orderFinalise.ticket_numero,
    rendu_monnaie,
  });
});

// ---------------------------------------------------------------------------
// POST /api/orders/:id/annuler
// ---------------------------------------------------------------------------
router.post('/:id/annuler', requireRole(...ROLES_CAISSE), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const order = chargerCommande(orderId);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  if (order.statut === 'annulee') {
    return res.status(400).json({ error: 'Commande déjà annulée' });
  }
  if (order.ticket_numero !== null) {
    if (!['admin', 'gerant'].includes(req.user.role)) {
      return res.status(403).json({
        error: 'Seul un gérant ou administrateur peut annuler une commande déjà encaissée',
        code: 'forbidden_role',
      });
    }
  }

  const motif = req.body?.motif || null;
  db.prepare("UPDATE orders SET statut = 'annulee' WHERE id = ?").run(orderId);
  journaliser('commande_annulee', {
    userId: req.user.id,
    details: JSON.stringify({ order_id: orderId, motif }),
  });

  // Phase 3 — Broadcast WS : commande annulée
  diffuser('kds:commande_annulee', { order_id: orderId });

  res.json({ success: true });
});

module.exports = router;
