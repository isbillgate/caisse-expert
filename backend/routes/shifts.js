/**
 * ============================================================================
 *  routes/shifts.js — Gestion des sessions de caisse (ouverture/fermeture)
 * ============================================================================
 *
 *  Un "shift" représente une session de travail du caissier :
 *    - Il commence avec un fond de caisse (billets en caisse avant ouverture)
 *    - Il se termine avec le total des encaissements espèces et carte
 *    - L'écart = total_especes - fond_caisse (différence entre ce qui devrait
 *      être dans le tiroir et ce qui y est)
 *
 *  Règle : UN SEUL shift ouvert par utilisateur à la fois.
 *  Règle : le paiement d'une commande requiert un shift ouvert (vérifiée
 *          dans orders.js).
 *
 *  Endpoints :
 *    GET  /api/shifts/courant   Retourne le shift ouvert (ou null)
 *    POST /api/shifts/ouvrir    Ouvre un shift
 *    POST /api/shifts/fermer    Ferme le shift courant avec calcul des totaux
 * ============================================================================
 */

const express = require('express');
const { db, journaliser } = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole   = require('../middleware/role');

const router = express.Router();
router.use(authMiddleware);
router.use(requireRole('caissier', 'gerant', 'admin'));

// ---------------------------------------------------------------------------
// GET /api/shifts/courant
// ---------------------------------------------------------------------------
router.get('/courant', (req, res) => {
  const shift = db.prepare(`
    SELECT * FROM shifts WHERE user_id = ? AND fermeture IS NULL
    ORDER BY ouverture DESC LIMIT 1
  `).get(req.user.id);
  res.json({ shift: shift || null });
});

// ---------------------------------------------------------------------------
// POST /api/shifts/ouvrir
// ---------------------------------------------------------------------------
router.post('/ouvrir', (req, res) => {
  // Vérifier qu'aucun shift n'est déjà ouvert
  const existant = db.prepare(
    'SELECT id FROM shifts WHERE user_id = ? AND fermeture IS NULL'
  ).get(req.user.id);
  if (existant) {
    return res.status(409).json({
      error: 'Une session de caisse est déjà ouverte. Fermez-la avant d\'en ouvrir une nouvelle.',
      code: 'shift_already_open',
    });
  }

  const fond = parseFloat(req.body?.fond_caisse) || 0;

  const result = db.prepare(
    'INSERT INTO shifts (user_id, fond_caisse) VALUES (?, ?)'
  ).run(req.user.id, fond);

  journaliser('shift_ouvert', {
    userId: req.user.id,
    details: JSON.stringify({ fond_caisse: fond }),
  });

  const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ shift });
});

// ---------------------------------------------------------------------------
// POST /api/shifts/fermer
// ---------------------------------------------------------------------------
router.post('/fermer', (req, res) => {
  const shift = db.prepare(
    'SELECT * FROM shifts WHERE user_id = ? AND fermeture IS NULL ORDER BY ouverture DESC LIMIT 1'
  ).get(req.user.id);

  if (!shift) {
    return res.status(404).json({
      error: 'Aucune session de caisse ouverte à fermer',
      code: 'no_open_shift',
    });
  }

  const notes = (req.body?.notes || '').trim() || null;

  // Calcul des totaux dans une transaction
  const fermerShift = db.transaction(() => {
    // Total espèces : somme des paiements espèces sur les commandes payées
    // PENDANT ce shift (depuis l'heure d'ouverture)
    const { total_especes } = db.prepare(`
      SELECT COALESCE(SUM(p.montant), 0) AS total_especes
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE p.mode = 'especes'
        AND o.statut = 'payee'
        AND o.paye_le >= ?
    `).get(shift.ouverture);

    const { total_carte } = db.prepare(`
      SELECT COALESCE(SUM(p.montant), 0) AS total_carte
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE p.mode = 'carte'
        AND o.statut = 'payee'
        AND o.paye_le >= ?
    `).get(shift.ouverture);

    // L'écart est la différence entre ce qu'on devrait avoir en caisse
    // (fond + encaissements espèces) et ce qu'on a réellement compté.
    // En Phase 2, on ne compte pas physiquement → on met ecart = 0 et
    // l'admin peut le saisir manuellement plus tard.
    const ecart = 0;

    db.prepare(`
      UPDATE shifts SET
        fermeture     = datetime('now'),
        total_especes = ?,
        total_carte   = ?,
        ecart         = ?,
        notes         = ?
      WHERE id = ?
    `).run(total_especes, total_carte, ecart, notes, shift.id);

    return db.prepare('SELECT * FROM shifts WHERE id = ?').get(shift.id);
  });

  const shiftFerme = fermerShift();
  journaliser('shift_ferme', {
    userId: req.user.id,
    details: JSON.stringify({
      shift_id: shift.id,
      total_especes: shiftFerme.total_especes,
      total_carte: shiftFerme.total_carte,
    }),
  });

  res.json({ shift: shiftFerme });
});

module.exports = router;
