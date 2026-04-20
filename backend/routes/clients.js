/**
 * ============================================================================
 *  routes/clients.js — Gestion de la base clients + fidélité (Phase 6)
 * ============================================================================
 *
 *  GET    /api/clients              Liste (recherche par nom/tel/email)
 *  GET    /api/clients/:id          Fiche client + historique achats
 *  POST   /api/clients              Créer un client
 *  PUT    /api/clients/:id          Modifier un client
 *  DELETE /api/clients/:id          Soft-delete (actif=0)
 *
 *  POST   /api/clients/:id/points   Ajuster les points manuellement (ajout ou déduction)
 *  GET    /api/clients/recherche    Recherche rapide pour la caisse (tel ou nom)
 * ============================================================================
 */

const express = require('express');
const { db }  = require('../database');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = express.Router();
router.use(requireAuth);

// ---------------------------------------------------------------------------
// GET /api/clients/recherche?q=... — recherche rapide (caisse / serveur)
// IMPORTANT : cette route DOIT être avant /:id
// ---------------------------------------------------------------------------
router.get('/recherche', (req, res) => {
  const q = (req.query.q || '').trim();
  if (q.length < 2) {
    return res.json([]);
  }
  const terme = `%${q}%`;
  const clients = db.prepare(`
    SELECT id, nom, prenom, telephone, email, points
    FROM clients
    WHERE actif = 1
      AND (telephone LIKE ? OR nom LIKE ? OR prenom LIKE ? OR email LIKE ?)
    ORDER BY nom ASC
    LIMIT 10
  `).all(terme, terme, terme, terme);
  res.json(clients);
});

// ---------------------------------------------------------------------------
// GET /api/clients — liste paginée
// ---------------------------------------------------------------------------
router.get('/', requireRole('admin', 'gerant', 'caissier'), (req, res) => {
  const page     = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limite   = Math.min(100, parseInt(req.query.limite, 10) || 50);
  const offset   = (page - 1) * limite;
  const recherche = (req.query.q || '').trim();

  let where = 'WHERE actif = 1';
  const params = [];

  if (recherche) {
    const terme = `%${recherche}%`;
    where += ' AND (nom LIKE ? OR prenom LIKE ? OR telephone LIKE ? OR email LIKE ?)';
    params.push(terme, terme, terme, terme);
  }

  const total = db.prepare(`SELECT COUNT(*) AS n FROM clients ${where}`).get(...params).n;
  const clients = db.prepare(`
    SELECT id, nom, prenom, telephone, email, points, cree_le
    FROM clients
    ${where}
    ORDER BY nom ASC
    LIMIT ? OFFSET ?
  `).all(...params, limite, offset);

  res.json({ clients, total, page, pages: Math.ceil(total / limite) });
});

// ---------------------------------------------------------------------------
// GET /api/clients/:id — fiche détaillée + historique achats
// ---------------------------------------------------------------------------
router.get('/:id', requireRole('admin', 'gerant', 'caissier'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND actif = 1').get(id);
  if (!client) return res.status(404).json({ error: 'Client introuvable' });

  // 10 dernières commandes payées
  const achats = db.prepare(`
    SELECT o.id, o.ticket_numero, o.total_ttc, o.points_gagnes, o.paye_le,
           o.promo_code, o.remise_montant
    FROM orders o
    WHERE o.client_id = ? AND o.statut = 'payee'
    ORDER BY o.paye_le DESC
    LIMIT 10
  `).all(id);

  // Cumul total achats
  const stats = db.prepare(`
    SELECT COUNT(*) AS nb_achats,
           COALESCE(SUM(total_ttc), 0) AS ca_total
    FROM orders
    WHERE client_id = ? AND statut = 'payee'
  `).get(id);

  res.json({ client, achats, stats });
});

// ---------------------------------------------------------------------------
// POST /api/clients — créer un client
// ---------------------------------------------------------------------------
router.post('/', requireRole('admin', 'gerant', 'caissier'), (req, res) => {
  const { nom, prenom = null, telephone = null, email = null, notes = null } = req.body || {};
  if (!nom || !nom.trim()) {
    return res.status(400).json({ error: 'Le nom est obligatoire' });
  }

  // Vérifier unicité téléphone si fourni
  if (telephone) {
    const existe = db.prepare('SELECT id FROM clients WHERE telephone = ?').get(telephone.trim());
    if (existe) {
      return res.status(409).json({ error: 'Ce numéro de téléphone est déjà utilisé' });
    }
  }

  const { lastInsertRowid } = db.prepare(`
    INSERT INTO clients (nom, prenom, telephone, email, notes)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    nom.trim(),
    prenom ? prenom.trim() : null,
    telephone ? telephone.trim() : null,
    email ? email.trim().toLowerCase() : null,
    notes || null
  );

  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(lastInsertRowid);
  res.status(201).json(client);
});

// ---------------------------------------------------------------------------
// PUT /api/clients/:id — modifier un client
// ---------------------------------------------------------------------------
router.put('/:id', requireRole('admin', 'gerant', 'caissier'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND actif = 1').get(id);
  if (!client) return res.status(404).json({ error: 'Client introuvable' });

  const { nom, prenom, telephone, email, notes } = req.body || {};

  // Vérifier unicité téléphone si modifié
  if (telephone && telephone.trim() !== client.telephone) {
    const existe = db.prepare(
      'SELECT id FROM clients WHERE telephone = ? AND id != ?'
    ).get(telephone.trim(), id);
    if (existe) {
      return res.status(409).json({ error: 'Ce numéro de téléphone est déjà utilisé' });
    }
  }

  db.prepare(`
    UPDATE clients SET
      nom       = COALESCE(?, nom),
      prenom    = ?,
      telephone = ?,
      email     = ?,
      notes     = ?
    WHERE id = ?
  `).run(
    nom ? nom.trim() : null,
    prenom !== undefined ? (prenom ? prenom.trim() : null) : client.prenom,
    telephone !== undefined ? (telephone ? telephone.trim() : null) : client.telephone,
    email !== undefined ? (email ? email.trim().toLowerCase() : null) : client.email,
    notes !== undefined ? (notes || null) : client.notes,
    id
  );

  const maj = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  res.json(maj);
});

// ---------------------------------------------------------------------------
// DELETE /api/clients/:id — soft-delete
// ---------------------------------------------------------------------------
router.delete('/:id', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const client = db.prepare('SELECT id FROM clients WHERE id = ? AND actif = 1').get(id);
  if (!client) return res.status(404).json({ error: 'Client introuvable' });

  db.prepare('UPDATE clients SET actif = 0 WHERE id = ?').run(id);
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// POST /api/clients/:id/points — ajuster les points manuellement
// Body : { delta: <nombre>, motif: <texte> }
//   delta > 0 : ajouter des points
//   delta < 0 : déduire des points (plancher à 0)
// ---------------------------------------------------------------------------
router.post('/:id/points', requireRole('admin', 'gerant'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND actif = 1').get(id);
  if (!client) return res.status(404).json({ error: 'Client introuvable' });

  const delta  = parseFloat(req.body?.delta);
  const motif  = req.body?.motif || 'Ajustement manuel';

  if (!Number.isFinite(delta)) {
    return res.status(400).json({ error: 'delta doit être un nombre' });
  }

  // Mettre les points à jour, plancher à 0
  const nouveaux = Math.max(0, client.points + delta);
  db.prepare('UPDATE clients SET points = ? WHERE id = ?').run(nouveaux, id);

  const maj = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  res.json({ client: maj, delta, motif });
});

module.exports = router;
