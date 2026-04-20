/**
 * stocks.js — Gestion du stock des produits (Phase 5)
 *
 * Le stock est décrémenté automatiquement lors de chaque paiement
 * (voir orders.js → POST /:id/payer).
 * Ce fichier gère les mouvements manuels (entrées, ajustements, inventaire)
 * et les alertes de rupture.
 */

const express     = require('express');
const router      = express.Router();
const { db }      = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole    = require('../middleware/role');

router.use(authMiddleware);

// ── GET /api/stocks ──────────────────────────────────────────────────────────
// Liste les produits actifs avec leur niveau de stock, seuil d'alerte
// et la quantité vendue aujourd'hui.
router.get('/', requireRole('admin', 'gerant'), (req, res) => {
  // Filtre optionnel ?alerte=1 pour n'afficher que les produits sous seuil
  const alerteOnly = req.query.alerte === '1';

  const produits = db.prepare(`
    SELECT
      p.id, p.nom, p.stock, p.stock_mini, p.unite, p.prix,
      c.nom AS categorie_nom,
      COALESCE((
        SELECT SUM(oi.quantite)
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE oi.product_id = p.id
          AND o.statut = 'payee'
          AND date(o.paye_le) = date('now')
      ), 0) AS vendu_aujourd_hui,
      COALESCE((
        SELECT SUM(oi.quantite)
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE oi.product_id = p.id
          AND o.statut = 'payee'
          AND date(o.paye_le) >= date('now', '-30 days')
      ), 0) AS vendu_30j
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.actif = 1
    ${alerteOnly ? 'AND p.stock <= p.stock_mini' : ''}
    ORDER BY c.nom ASC, p.nom ASC
  `).all();

  // Statistiques globales d'alerte
  const { nb_alertes } = db.prepare(`
    SELECT COUNT(*) AS nb_alertes FROM products
    WHERE actif = 1 AND stock <= stock_mini AND stock_mini > 0
  `).get();

  res.json({ produits, nb_alertes });
});

// ── PUT /api/stocks/:productId — modifier le stock_mini (seuil d'alerte) ────
router.put('/:productId', requireRole('admin', 'gerant'), (req, res) => {
  const { stock_mini } = req.body;
  if (stock_mini == null || !Number.isFinite(parseFloat(stock_mini))) {
    return res.status(400).json({ error: 'stock_mini invalide' });
  }
  const produit = db.prepare('SELECT id, nom FROM products WHERE id = ? AND actif = 1').get(req.params.productId);
  if (!produit) return res.status(404).json({ error: 'Produit introuvable' });

  db.prepare('UPDATE products SET stock_mini = ? WHERE id = ?')
    .run(parseFloat(stock_mini), req.params.productId);

  res.json({ ok: true });
});

// ── GET /api/stocks/mouvements ───────────────────────────────────────────────
// Historique des mouvements de stock (50 derniers par défaut)
router.get('/mouvements', requireRole('admin', 'gerant'), (req, res) => {
  const productId = req.query.product_id ? parseInt(req.query.product_id, 10) : null;
  const limit     = Math.min(parseInt(req.query.limit, 10) || 100, 500);

  const mouvements = db.prepare(`
    SELECT
      sm.*,
      p.nom AS produit_nom,
      u.prenom || ' ' || u.nom AS user_nom
    FROM stock_movements sm
    LEFT JOIN products p ON p.id = sm.product_id
    LEFT JOIN users    u ON u.id = sm.user_id
    ${productId ? 'WHERE sm.product_id = ?' : ''}
    ORDER BY sm.cree_le DESC
    LIMIT ${limit}
  `).all(...(productId ? [productId] : []));

  res.json({ mouvements });
});

// ── POST /api/stocks/mouvements — saisir un mouvement manuel ─────────────────
// type : 'entree' | 'ajustement' | 'sortie'
router.post('/mouvements', requireRole('admin', 'gerant'), (req, res) => {
  const { product_id, type, quantite, motif } = req.body;

  const TYPES_VALIDES = ['entree', 'ajustement', 'sortie'];
  if (!TYPES_VALIDES.includes(type)) {
    return res.status(400).json({ error: `Type invalide. Valeurs : ${TYPES_VALIDES.join(', ')}` });
  }
  const qte = parseFloat(quantite);
  if (!Number.isFinite(qte) || qte <= 0) {
    return res.status(400).json({ error: 'Quantité invalide (doit être > 0)' });
  }

  const produit = db.prepare('SELECT id, nom, stock FROM products WHERE id = ? AND actif = 1').get(product_id);
  if (!produit) return res.status(404).json({ error: 'Produit introuvable' });

  db.transaction(() => {
    // Recalculer le stock selon le type
    let nouveauStock;
    if (type === 'entree') {
      nouveauStock = produit.stock + qte;
    } else if (type === 'sortie') {
      nouveauStock = Math.max(0, produit.stock - qte);
    } else {
      // ajustement : on fixe le stock À la quantité saisie
      nouveauStock = qte;
    }

    db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(nouveauStock, product_id);
    db.prepare(`
      INSERT INTO stock_movements (product_id, type, quantite, motif, user_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(product_id, type, qte, motif?.trim() || null, req.user.id);
  })();

  const produitMaj = db.prepare('SELECT id, nom, stock, stock_mini FROM products WHERE id = ?').get(product_id);
  res.status(201).json({ produit: produitMaj });
});

module.exports = router;
