/**
 * ============================================================================
 *  routes/products.js — CRUD des produits du catalogue
 * ============================================================================
 *
 *  Endpoints :
 *    GET    /api/products             Liste (tous auth) + ?category_id=X &actif=1
 *    POST   /api/products             Créer (admin, gerant)
 *    PUT    /api/products/:id         Modifier (admin, gerant)
 *    DELETE /api/products/:id         Désactiver soft-delete (admin, gerant)
 *
 *  Le GET retourne aussi `categorie_nom` via JOIN pour éviter un second appel
 *  côté caisse. Le prix stocké est TTC (convention marocaine).
 * ============================================================================
 */

const express = require('express');
const { db, journaliser } = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole   = require('../middleware/role');

const router = express.Router();
router.use(authMiddleware);

// ---------------------------------------------------------------------------
// GET /api/products
// ---------------------------------------------------------------------------
router.get('/', (req, res) => {
  const conditions = [];
  const params = [];

  if (req.query.category_id) {
    conditions.push('p.category_id = ?');
    params.push(parseInt(req.query.category_id, 10));
  }
  if (req.query.actif === '1') {
    conditions.push('p.actif = 1');
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const sql = `
    SELECT p.*, c.nom AS categorie_nom, c.couleur AS categorie_couleur
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    ${where}
    ORDER BY c.ordre ASC, p.nom ASC
  `;
  const products = db.prepare(sql).all(...params);
  res.json({ products });
});

// ---------------------------------------------------------------------------
// POST /api/products
// ---------------------------------------------------------------------------
router.post('/', requireRole('admin', 'gerant'), (req, res) => {
  const {
    category_id,
    nom,
    description = null,
    prix,
    prix_achat = null,
    unite = 'unite',
    code_barre = null,
  } = req.body || {};

  // Validations
  if (!category_id) return res.status(400).json({ error: 'La catégorie est obligatoire' });
  const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND actif = 1').get(category_id);
  if (!cat) return res.status(400).json({ error: 'Catégorie introuvable ou inactive' });

  if (!nom || !nom.trim()) return res.status(400).json({ error: 'Le nom du produit est obligatoire' });

  const prixNum = parseFloat(prix);
  if (!Number.isFinite(prixNum) || prixNum < 0) {
    return res.status(400).json({ error: 'Prix invalide (nombre positif attendu)' });
  }

  // Unicité du code-barres (si fourni)
  if (code_barre) {
    const existant = db.prepare('SELECT id FROM products WHERE code_barre = ?').get(code_barre);
    if (existant) {
      return res.status(409).json({ error: `Code-barres ${code_barre} déjà utilisé par le produit #${existant.id}` });
    }
  }

  const result = db.prepare(`
    INSERT INTO products (category_id, nom, description, prix, prix_achat, unite, code_barre)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    parseInt(category_id, 10),
    nom.trim(),
    description || null,
    prixNum,
    prix_achat !== null && prix_achat !== '' ? parseFloat(prix_achat) : null,
    unite || 'unite',
    code_barre || null
  );

  const produit = db.prepare(`
    SELECT p.*, c.nom AS categorie_nom FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.id = ?
  `).get(result.lastInsertRowid);

  journaliser('produit_cree', { userId: req.user.id, details: nom });
  res.status(201).json(produit);
});

// ---------------------------------------------------------------------------
// PUT /api/products/:id
// ---------------------------------------------------------------------------
router.put('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const produit = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!produit) return res.status(404).json({ error: 'Produit introuvable' });

  const {
    category_id, nom, description, prix, prix_achat, unite, code_barre,
  } = req.body || {};

  // Validation partielle (on ne valide que les champs fournis)
  if (category_id !== undefined) {
    const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND actif = 1').get(category_id);
    if (!cat) return res.status(400).json({ error: 'Catégorie introuvable ou inactive' });
  }
  if (prix !== undefined) {
    const p = parseFloat(prix);
    if (!Number.isFinite(p) || p < 0) return res.status(400).json({ error: 'Prix invalide' });
  }
  if (code_barre !== undefined && code_barre) {
    const existant = db.prepare('SELECT id FROM products WHERE code_barre = ? AND id != ?').get(code_barre, id);
    if (existant) return res.status(409).json({ error: `Code-barres déjà utilisé par produit #${existant.id}` });
  }

  db.prepare(`
    UPDATE products SET
      category_id = ?,
      nom         = ?,
      description = ?,
      prix        = ?,
      prix_achat  = ?,
      unite       = ?,
      code_barre  = ?
    WHERE id = ?
  `).run(
    category_id !== undefined ? parseInt(category_id, 10) : produit.category_id,
    nom         !== undefined ? nom.trim()                : produit.nom,
    description !== undefined ? description               : produit.description,
    prix        !== undefined ? parseFloat(prix)          : produit.prix,
    prix_achat  !== undefined ? (prix_achat !== '' && prix_achat !== null ? parseFloat(prix_achat) : null) : produit.prix_achat,
    unite       !== undefined ? unite                     : produit.unite,
    code_barre  !== undefined ? (code_barre || null)      : produit.code_barre,
    id
  );

  const updated = db.prepare(`
    SELECT p.*, c.nom AS categorie_nom FROM products p
    LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?
  `).get(id);
  res.json(updated);
});

// ---------------------------------------------------------------------------
// DELETE /api/products/:id  (soft-delete)
// ---------------------------------------------------------------------------
router.delete('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const produit = db.prepare('SELECT id, actif FROM products WHERE id = ?').get(id);
  if (!produit) return res.status(404).json({ error: 'Produit introuvable' });
  if (!produit.actif) return res.status(400).json({ error: 'Produit déjà désactivé' });

  db.prepare('UPDATE products SET actif = 0 WHERE id = ?').run(id);
  journaliser('produit_desactive', { userId: req.user.id, details: `id=${id}` });
  res.json({ success: true });
});

module.exports = router;
