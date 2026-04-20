/**
 * ============================================================================
 *  routes/printers.js — CRUD complet des imprimantes (Phase 3)
 * ============================================================================
 *
 *  Routes :
 *    GET    /api/printers           Liste toutes les imprimantes
 *    POST   /api/printers           Créer une imprimante
 *    PUT    /api/printers/:id       Modifier la configuration
 *    DELETE /api/printers/:id       Désactiver (soft-delete)
 *    POST   /api/printers/:id/test  Test de connexion TCP (réseau uniquement)
 *
 *  Connexions supportées :
 *    - reseau   : TCP/IP → adresse_ip + port_tcp (défaut 9100)
 *    - usb      : /dev/usb/lp0 ou \\.\USB001 (Windows)
 *    - serie    : COM1, COM2, /dev/ttyS0
 *    - bluetooth: adresse MAC (Phase 4)
 *
 *  Types d'imprimantes :
 *    - caisse   : ticket de caisse principal
 *    - cuisine  : bon de commande cuisine
 *    - bar      : bon de commande bar
 *    - autre    : tout usage
 * ============================================================================
 */

const express = require('express');
const net     = require('net');
const { db }  = require('../database');
const authMw  = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = express.Router();
router.use(authMw);
router.use(requireRole('admin', 'gerant'));

const CONNEXIONS_VALIDES = ['usb', 'reseau', 'serie', 'bluetooth'];
const TYPES_VALIDES      = ['caisse', 'cuisine', 'bar', 'autre'];

// ---------------------------------------------------------------------------
// GET /api/printers — liste complète
// ---------------------------------------------------------------------------
router.get('/', (req, res) => {
  const printers = db.prepare(`
    SELECT id, nom, type, connexion, adresse_ip, port_tcp, port_serie, largeur_papier, actif
    FROM printers
    ORDER BY nom
  `).all();
  res.json({ printers });
});

// ---------------------------------------------------------------------------
// POST /api/printers — créer une imprimante
// ---------------------------------------------------------------------------
router.post('/', (req, res) => {
  const { nom, type = 'caisse', connexion = 'usb', adresse_ip, port_tcp, port_serie, largeur_papier = 80 } = req.body || {};

  if (!nom?.trim()) return res.status(400).json({ error: 'Le nom est obligatoire' });
  if (!CONNEXIONS_VALIDES.includes(connexion)) {
    return res.status(400).json({ error: `connexion invalide. Valeurs : ${CONNEXIONS_VALIDES.join(', ')}` });
  }
  if (!TYPES_VALIDES.includes(type)) {
    return res.status(400).json({ error: `type invalide. Valeurs : ${TYPES_VALIDES.join(', ')}` });
  }
  if (connexion === 'reseau' && !adresse_ip?.trim()) {
    return res.status(400).json({ error: 'adresse_ip obligatoire pour connexion réseau' });
  }

  const result = db.prepare(`
    INSERT INTO printers (nom, type, connexion, adresse_ip, port_tcp, port_serie, largeur_papier, actif)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    nom.trim(),
    type,
    connexion,
    adresse_ip?.trim() || null,
    port_tcp ? parseInt(port_tcp, 10) : 9100,
    port_serie?.trim() || null,
    parseInt(largeur_papier, 10) || 80,
  );

  const printer = db.prepare('SELECT * FROM printers WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ printer });
});

// ---------------------------------------------------------------------------
// PUT /api/printers/:id — modifier la configuration
// ---------------------------------------------------------------------------
router.put('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const printer = db.prepare('SELECT * FROM printers WHERE id = ?').get(id);
  if (!printer) return res.status(404).json({ error: 'Imprimante introuvable' });

  const { nom, type, connexion, adresse_ip, port_tcp, port_serie, largeur_papier } = req.body || {};

  if (connexion && !CONNEXIONS_VALIDES.includes(connexion)) {
    return res.status(400).json({ error: `connexion invalide` });
  }
  if (type && !TYPES_VALIDES.includes(type)) {
    return res.status(400).json({ error: `type invalide` });
  }

  db.prepare(`
    UPDATE printers SET
      nom            = COALESCE(?, nom),
      type           = COALESCE(?, type),
      connexion      = COALESCE(?, connexion),
      adresse_ip     = COALESCE(?, adresse_ip),
      port_tcp       = COALESCE(?, port_tcp),
      port_serie     = COALESCE(?, port_serie),
      largeur_papier = COALESCE(?, largeur_papier)
    WHERE id = ?
  `).run(
    nom?.trim() || null,
    type || null,
    connexion || null,
    adresse_ip?.trim() || null,
    port_tcp ? parseInt(port_tcp, 10) : null,
    port_serie?.trim() || null,
    largeur_papier ? parseInt(largeur_papier, 10) : null,
    id,
  );

  const updated = db.prepare('SELECT * FROM printers WHERE id = ?').get(id);
  res.json({ printer: updated });
});

// ---------------------------------------------------------------------------
// DELETE /api/printers/:id — désactiver (soft-delete)
// ---------------------------------------------------------------------------
router.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const printer = db.prepare('SELECT * FROM printers WHERE id = ?').get(id);
  if (!printer) return res.status(404).json({ error: 'Imprimante introuvable' });

  // Vérifier si des catégories utilisent cette imprimante
  const nbCategories = db.prepare(
    'SELECT COUNT(*) AS n FROM categories WHERE printer_id = ? AND actif = 1'
  ).get(id).n;

  if (nbCategories > 0) {
    return res.status(409).json({
      error: `${nbCategories} catégorie(s) utilisent cette imprimante. Réassignez-les avant de désactiver.`,
      code: 'printer_in_use',
    });
  }

  db.prepare('UPDATE printers SET actif = 0 WHERE id = ?').run(id);
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// POST /api/printers/:id/test — tester la connexion TCP à une imprimante réseau
// ---------------------------------------------------------------------------
router.post('/:id/test', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const printer = db.prepare('SELECT * FROM printers WHERE id = ? AND actif = 1').get(id);
  if (!printer) return res.status(404).json({ error: 'Imprimante introuvable' });

  if (printer.connexion !== 'reseau') {
    return res.status(400).json({
      error: 'Le test de connexion n\'est disponible que pour les imprimantes réseau (TCP/IP)',
      code: 'not_network',
    });
  }
  if (!printer.adresse_ip) {
    return res.status(400).json({ error: 'Adresse IP non configurée', code: 'no_ip' });
  }

  const port = printer.port_tcp || 9100;
  const debut = Date.now();

  // Test de connexion TCP simple (sans envoyer de données)
  await new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const fin = (ok, msg) => {
      if (done) return;
      done = true;
      socket.destroy();
      const ms = Date.now() - debut;
      if (ok) {
        res.json({ success: true, message: `Imprimante joignable en ${ms}ms`, latence_ms: ms });
      } else {
        res.status(502).json({ success: false, error: msg, code: 'unreachable' });
      }
      resolve();
    };
    socket.setTimeout(4000);
    socket.on('connect',  () => fin(true));
    socket.on('error',    (e) => fin(false, e.message));
    socket.on('timeout',  () => fin(false, `Timeout — ${printer.adresse_ip}:${port} injoignable`));
    socket.connect(port, printer.adresse_ip);
  });
});

module.exports = router;
