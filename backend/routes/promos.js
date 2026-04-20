/**
 * ============================================================================
 *  routes/promos.js — Codes promotionnels (Phase 6)
 * ============================================================================
 *
 *  GET    /api/promos              Liste de tous les codes promo
 *  POST   /api/promos              Créer un code promo
 *  PUT    /api/promos/:id          Modifier un code promo
 *  DELETE /api/promos/:id          Soft-delete (actif=0)
 *
 *  POST   /api/promos/valider      Vérifier un code avant de l'appliquer
 *    Body : { code: "PROMO20", total_ttc: 150 }
 *    Réponse : { valide: true, remise_montant: 30, libelle: "..." }
 *             ou { valide: false, raison: "..." }
 * ============================================================================
 */

const express = require('express');
const { db }  = require('../database');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = express.Router();
router.use(requireAuth);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Calcule le montant de remise en MAD pour un code promo donné.
 * Retourne { valide, remise_montant, libelle, promo } ou { valide: false, raison }
 */
function evaluerPromo(code, totalTTC) {
  const promo = db.prepare(
    'SELECT * FROM promos WHERE code = ? AND actif = 1'
  ).get(code.trim().toUpperCase());

  if (!promo) {
    return { valide: false, raison: 'Code promo invalide ou inactif' };
  }

  // Vérifier les dates de validité
  const now = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  if (promo.date_debut && promo.date_debut > now) {
    return { valide: false, raison: `Ce code n'est pas encore actif (début : ${promo.date_debut})` };
  }
  if (promo.date_fin && promo.date_fin < now) {
    return { valide: false, raison: `Ce code promo a expiré (fin : ${promo.date_fin})` };
  }

  // Vérifier le nombre max d'utilisations
  if (promo.utilisations_max > 0 && promo.utilisations >= promo.utilisations_max) {
    return { valide: false, raison: 'Ce code promo a atteint son nombre maximum d\'utilisations' };
  }

  // Vérifier le montant minimum d'achat
  if (totalTTC < promo.min_achat) {
    return {
      valide: false,
      raison: `Achat minimum requis : ${promo.min_achat.toFixed(2)} MAD (panier actuel : ${totalTTC.toFixed(2)} MAD)`,
    };
  }

  // Calculer le montant de remise
  let remise_montant = 0;
  if (promo.type === 'pourcent') {
    remise_montant = Math.round((totalTTC * promo.valeur / 100) * 100) / 100;
  } else {
    // montant fixe — ne peut pas dépasser le total
    remise_montant = Math.min(promo.valeur, totalTTC);
  }

  return {
    valide: true,
    remise_montant,
    libelle: promo.libelle || promo.code,
    promo,
  };
}

// ---------------------------------------------------------------------------
// POST /api/promos/valider — vérifier un code (appelé depuis la caisse)
// IMPORTANT : avant /:id
// ---------------------------------------------------------------------------
router.post('/valider', (req, res) => {
  const { code, total_ttc } = req.body || {};
  if (!code) return res.status(400).json({ error: 'code obligatoire' });
  const totalTTC = parseFloat(total_ttc) || 0;

  const resultat = evaluerPromo(code, totalTTC);
  res.json(resultat);
});

// ---------------------------------------------------------------------------
// GET /api/promos — liste de tous les codes
// ---------------------------------------------------------------------------
router.get('/', requireRole('admin', 'gerant'), (req, res) => {
  const promos = db.prepare(`
    SELECT *,
      CASE
        WHEN actif = 0 THEN 'inactif'
        WHEN utilisations_max > 0 AND utilisations >= utilisations_max THEN 'epuise'
        WHEN date_fin IS NOT NULL AND date_fin < date('now') THEN 'expire'
        WHEN date_debut IS NOT NULL AND date_debut > date('now') THEN 'a_venir'
        ELSE 'actif'
      END AS etat
    FROM promos
    ORDER BY cree_le DESC
  `).all();
  res.json(promos);
});

// ---------------------------------------------------------------------------
// POST /api/promos — créer un code promo
// ---------------------------------------------------------------------------
router.post('/', requireRole('admin', 'gerant'), (req, res) => {
  const {
    code, libelle = null,
    type, valeur,
    min_achat = 0,
    utilisations_max = 0,
    date_debut = null,
    date_fin   = null,
  } = req.body || {};

  if (!code || !code.trim()) {
    return res.status(400).json({ error: 'Le code est obligatoire' });
  }
  if (!['pourcent', 'montant'].includes(type)) {
    return res.status(400).json({ error: 'type doit être "pourcent" ou "montant"' });
  }
  const valeurNum = parseFloat(valeur);
  if (!Number.isFinite(valeurNum) || valeurNum <= 0) {
    return res.status(400).json({ error: 'valeur doit être un nombre positif' });
  }
  if (type === 'pourcent' && valeurNum > 100) {
    return res.status(400).json({ error: 'Une remise en % ne peut pas dépasser 100' });
  }

  const codeNorm = code.trim().toUpperCase();

  // Unicité du code
  const existe = db.prepare('SELECT id FROM promos WHERE code = ?').get(codeNorm);
  if (existe) {
    return res.status(409).json({ error: 'Ce code promo existe déjà' });
  }

  const { lastInsertRowid } = db.prepare(`
    INSERT INTO promos (code, libelle, type, valeur, min_achat, utilisations_max, date_debut, date_fin)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    codeNorm, libelle || null, type, valeurNum,
    parseFloat(min_achat) || 0,
    parseInt(utilisations_max, 10) || 0,
    date_debut || null, date_fin || null
  );

  const promo = db.prepare('SELECT * FROM promos WHERE id = ?').get(lastInsertRowid);
  res.status(201).json(promo);
});

// ---------------------------------------------------------------------------
// PUT /api/promos/:id — modifier un code promo
// ---------------------------------------------------------------------------
router.put('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const promo = db.prepare('SELECT * FROM promos WHERE id = ?').get(id);
  if (!promo) return res.status(404).json({ error: 'Promo introuvable' });

  const {
    libelle, type, valeur,
    min_achat, utilisations_max,
    date_debut, date_fin, actif,
  } = req.body || {};

  // Validation type si fourni
  if (type && !['pourcent', 'montant'].includes(type)) {
    return res.status(400).json({ error: 'type invalide' });
  }
  if (valeur !== undefined) {
    const v = parseFloat(valeur);
    if (!Number.isFinite(v) || v <= 0) {
      return res.status(400).json({ error: 'valeur invalide' });
    }
  }

  db.prepare(`
    UPDATE promos SET
      libelle          = COALESCE(?, libelle),
      type             = COALESCE(?, type),
      valeur           = COALESCE(?, valeur),
      min_achat        = COALESCE(?, min_achat),
      utilisations_max = COALESCE(?, utilisations_max),
      date_debut       = COALESCE(?, date_debut),
      date_fin         = COALESCE(?, date_fin),
      actif            = COALESCE(?, actif)
    WHERE id = ?
  `).run(
    libelle !== undefined ? (libelle || null) : null,
    type    || null,
    valeur  !== undefined ? parseFloat(valeur) : null,
    min_achat !== undefined ? parseFloat(min_achat) : null,
    utilisations_max !== undefined ? parseInt(utilisations_max, 10) : null,
    date_debut !== undefined ? (date_debut || null) : null,
    date_fin   !== undefined ? (date_fin   || null) : null,
    actif !== undefined ? (actif ? 1 : 0) : null,
    id
  );

  const maj = db.prepare('SELECT * FROM promos WHERE id = ?').get(id);
  res.json(maj);
});

// ---------------------------------------------------------------------------
// DELETE /api/promos/:id — soft-delete
// ---------------------------------------------------------------------------
router.delete('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const promo = db.prepare('SELECT id FROM promos WHERE id = ?').get(id);
  if (!promo) return res.status(404).json({ error: 'Promo introuvable' });

  db.prepare('UPDATE promos SET actif = 0 WHERE id = ?').run(id);
  res.json({ success: true });
});

// On exporte aussi evaluerPromo pour l'utiliser dans orders.js
module.exports = router;
module.exports.evaluerPromo = evaluerPromo;
