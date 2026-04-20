/**
 * tables.js — CRUD des tables de salle + génération de tokens QR (Phase 4)
 *
 * Chaque table a un `qr_token` (UUID) unique qui est encodé dans le QR code.
 * L'URL publique est : /menu/<qr_token>
 * Le token peut être régénéré si le QR est compromis.
 */

const express  = require('express');
const router   = express.Router();
const crypto   = require('crypto');
const { db }      = require('../database');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/role');

const ROLES_GESTION = ['admin', 'gerant'];
const ROLES_LECTURE = ['admin', 'gerant', 'serveur', 'caissier'];

// ── GET /api/tables ─────────────────────────────────────────────────────────
// Retourne toutes les tables actives, avec le nb de commandes en cours.
router.get('/', requireAuth, requireRole(...ROLES_LECTURE), (req, res) => {
  const tables = db.prepare(`
    SELECT
      t.*,
      (SELECT COUNT(*) FROM orders o
       WHERE o.table_id = t.id
         AND o.statut IN ('ouverte','envoyee','prete','servie')) AS commandes_actives
    FROM tables t
    WHERE t.actif = 1
    ORDER BY t.zone ASC NULLS LAST, t.numero ASC
  `).all();
  res.json({ tables });
});

// ── POST /api/tables ─────────────────────────────────────────────────────────
// Créer une nouvelle table. Le token QR est généré automatiquement.
router.post('/', requireAuth, requireRole(...ROLES_GESTION), (req, res) => {
  const { numero, capacite = 4, zone = null } = req.body;
  if (!numero?.trim()) {
    return res.status(400).json({ error: 'Le numéro (ou nom) de table est obligatoire' });
  }

  const qr_token = crypto.randomUUID();
  try {
    const result = db.prepare(`
      INSERT INTO tables (numero, capacite, zone, qr_token, actif, statut)
      VALUES (?, ?, ?, ?, 1, 'libre')
    `).run(numero.trim(), capacite || 4, zone || null, qr_token);

    const table = db.prepare('SELECT * FROM tables WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ table });
  } catch (e) {
    if (e.message.includes('UNIQUE')) {
      return res.status(409).json({ error: `La table "${numero.trim()}" existe déjà` });
    }
    throw e;
  }
});

// ── PUT /api/tables/:id ──────────────────────────────────────────────────────
// Modifier le numéro, la capacité, la zone ou le statut d'une table.
router.put('/:id', requireAuth, requireRole(...ROLES_GESTION), (req, res) => {
  const table = db.prepare('SELECT * FROM tables WHERE id = ? AND actif = 1').get(req.params.id);
  if (!table) return res.status(404).json({ error: 'Table introuvable' });

  const { numero, capacite, zone, statut } = req.body;

  // On applique uniquement les champs fournis (PATCH-style dans un PUT)
  const nouveauNumero   = numero?.trim()    ?? table.numero;
  const nouvelleCapacite = capacite != null  ? capacite   : table.capacite;
  const nouvelleZone    = zone !== undefined ? zone        : table.zone;
  const nouveauStatut   = statut            ?? table.statut;

  const STATUTS_VALIDES = ['libre', 'occupee', 'reservee'];
  if (!STATUTS_VALIDES.includes(nouveauStatut)) {
    return res.status(400).json({ error: 'Statut invalide' });
  }

  try {
    db.prepare(`
      UPDATE tables SET numero = ?, capacite = ?, zone = ?, statut = ?
      WHERE id = ?
    `).run(nouveauNumero, nouvelleCapacite, nouvelleZone, nouveauStatut, req.params.id);

    const updated = db.prepare('SELECT * FROM tables WHERE id = ?').get(req.params.id);
    res.json({ table: updated });
  } catch (e) {
    if (e.message.includes('UNIQUE')) {
      return res.status(409).json({ error: `La table "${nouveauNumero}" existe déjà` });
    }
    throw e;
  }
});

// ── DELETE /api/tables/:id ───────────────────────────────────────────────────
// Désactivation douce. Refusé si des commandes sont en cours sur cette table.
router.delete('/:id', requireAuth, requireRole(...ROLES_GESTION), (req, res) => {
  const table = db.prepare('SELECT * FROM tables WHERE id = ? AND actif = 1').get(req.params.id);
  if (!table) return res.status(404).json({ error: 'Table introuvable' });

  const { n } = db.prepare(`
    SELECT COUNT(*) AS n FROM orders
    WHERE table_id = ? AND statut IN ('ouverte','envoyee','prete','servie')
  `).get(req.params.id);

  if (n > 0) {
    return res.status(409).json({
      error: `Cette table a ${n} commande(s) en cours. Clôturez-les avant de la supprimer.`,
    });
  }

  db.prepare('UPDATE tables SET actif = 0 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── POST /api/tables/:id/regenerer-qr ───────────────────────────────────────
// Génère un nouveau token QR pour la table (invalide l'ancien QR code imprimé).
router.post('/:id/regenerer-qr', requireAuth, requireRole(...ROLES_GESTION), (req, res) => {
  const table = db.prepare('SELECT * FROM tables WHERE id = ? AND actif = 1').get(req.params.id);
  if (!table) return res.status(404).json({ error: 'Table introuvable' });

  const qr_token = crypto.randomUUID();
  db.prepare('UPDATE tables SET qr_token = ? WHERE id = ?').run(qr_token, req.params.id);

  const updated = db.prepare('SELECT * FROM tables WHERE id = ?').get(req.params.id);
  res.json({ table: updated });
});

module.exports = router;
