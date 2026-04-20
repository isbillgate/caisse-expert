/**
 * ============================================================================
 *  routes/categories.js — CRUD des catégories de produits
 * ============================================================================
 *
 *  Endpoints :
 *    GET    /api/categories          Liste (tous auth)
 *    POST   /api/categories          Créer (admin, gerant)
 *    PUT    /api/categories/:id      Modifier (admin, gerant)
 *    DELETE /api/categories/:id      Désactiver soft-delete (admin, gerant)
 *
 *  Règle : une catégorie ne peut être désactivée que si elle n'a plus de
 *  produits actifs (sinon l'interface caisse aurait des produits sans catégorie).
 * ============================================================================
 */

const express = require('express');
const { db, journaliser } = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole   = require('../middleware/role');

const router = express.Router();

// Toutes les routes requièrent au moins un token JWT valide
router.use(authMiddleware);

// ---------------------------------------------------------------------------
// GET /api/categories
// ---------------------------------------------------------------------------
router.get('/', (req, res) => {
  const actifSeulement = req.query.actif === '1';
  const sql = actifSeulement
    ? 'SELECT c.*, p.nom AS printer_nom FROM categories c LEFT JOIN printers p ON p.id = c.printer_id WHERE c.actif = 1 ORDER BY c.ordre ASC, c.nom ASC'
    : 'SELECT c.*, p.nom AS printer_nom FROM categories c LEFT JOIN printers p ON p.id = c.printer_id ORDER BY c.ordre ASC, c.nom ASC';
  const categories = db.prepare(sql).all();
  res.json({ categories });
});

// ---------------------------------------------------------------------------
// POST /api/categories
// ---------------------------------------------------------------------------
router.post('/', requireRole('admin', 'gerant'), (req, res) => {
  const { nom, ordre = 0, couleur = null, printer_id = null } = req.body || {};

  if (!nom || !nom.trim()) {
    return res.status(400).json({ error: 'Le nom de la catégorie est obligatoire' });
  }
  if (nom.trim().length > 100) {
    return res.status(400).json({ error: 'Nom trop long (max 100 caractères)' });
  }
  if (couleur && !/^#[0-9A-Fa-f]{6}$/.test(couleur)) {
    return res.status(400).json({ error: 'Couleur invalide, format attendu : #RRGGBB' });
  }
  if (printer_id !== null) {
    const printer = db.prepare('SELECT id FROM printers WHERE id = ?').get(printer_id);
    if (!printer) {
      return res.status(400).json({ error: `Imprimante ${printer_id} introuvable` });
    }
  }

  const result = db.prepare(
    'INSERT INTO categories (nom, ordre, couleur, printer_id) VALUES (?, ?, ?, ?)'
  ).run(nom.trim(), Number(ordre) || 0, couleur, printer_id);

  const categorie = db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid);
  journaliser('categorie_creee', { userId: req.user.id, details: nom });
  res.status(201).json(categorie);
});

// ---------------------------------------------------------------------------
// PUT /api/categories/:id
// ---------------------------------------------------------------------------
router.put('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!cat) return res.status(404).json({ error: 'Catégorie introuvable' });

  const { nom, ordre, couleur, printer_id } = req.body || {};

  if (nom !== undefined && (!nom || !nom.trim())) {
    return res.status(400).json({ error: 'Le nom ne peut pas être vide' });
  }
  if (couleur !== undefined && couleur !== null && !/^#[0-9A-Fa-f]{6}$/.test(couleur)) {
    return res.status(400).json({ error: 'Couleur invalide, format attendu : #RRGGBB' });
  }

  // On ne met à jour que les champs fournis
  const nouveauNom       = nom       !== undefined ? nom.trim()          : cat.nom;
  const nouvelOrdre      = ordre     !== undefined ? Number(ordre) || 0  : cat.ordre;
  const nouvelleCouleur  = couleur   !== undefined ? couleur             : cat.couleur;
  const nouveauPrinterId = printer_id !== undefined ? printer_id         : cat.printer_id;

  db.prepare(
    'UPDATE categories SET nom = ?, ordre = ?, couleur = ?, printer_id = ? WHERE id = ?'
  ).run(nouveauNom, nouvelOrdre, nouvelleCouleur, nouveauPrinterId, id);

  const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.json(updated);
});

// ---------------------------------------------------------------------------
// DELETE /api/categories/:id  (soft-delete)
// ---------------------------------------------------------------------------
router.delete('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!cat) return res.status(404).json({ error: 'Catégorie introuvable' });
  if (!cat.actif) return res.status(400).json({ error: 'Catégorie déjà désactivée' });

  // Empêcher la désactivation si des produits actifs appartiennent à cette catégorie
  const { n } = db.prepare(
    'SELECT COUNT(*) AS n FROM products WHERE category_id = ? AND actif = 1'
  ).get(id);
  if (n > 0) {
    return res.status(409).json({
      error: `Cette catégorie contient ${n} produit(s) actif(s). Désactivez-les d'abord.`,
      code: 'has_active_products',
    });
  }

  db.prepare('UPDATE categories SET actif = 0 WHERE id = ?').run(id);
  journaliser('categorie_desactivee', { userId: req.user.id, details: `id=${id}` });
  res.json({ success: true });
});

module.exports = router;
