/**
 * ============================================================================
 *  routes/tickets.js — Impression des tickets de caisse
 * ============================================================================
 *
 *  Routes :
 *    GET  /api/tickets/:id/html     → HTML imprimable (ouvrir dans onglet)
 *    POST /api/tickets/:id/imprimer → Envoi ESC/POS TCP à l'imprimante configurée
 *
 *  Sécurité : nécessite d'être connecté (caissier+). Les tickets HTML sont
 *  générés dynamiquement — pas de fichiers sur disque.
 *
 *  Flux navigateur :
 *    1. Après paiement dans caisse.js : window.open('/api/tickets/42/html', '_blank')
 *    2. La page HTML s'ouvre avec window.print() auto
 *    3. L'utilisateur choisit l'imprimante dans le dialogue système
 *
 *  Flux ESC/POS réseau :
 *    1. POST /api/tickets/42/imprimer { printer_id: 3 }
 *    2. Le serveur ouvre une socket TCP vers l'IP:port de l'imprimante
 *    3. Envoie le buffer ESC/POS
 *    4. Ferme la connexion
 * ============================================================================
 */

const express = require('express');
const { db }  = require('../database');
const authMw  = require('../middleware/auth');
const requireRole = require('../middleware/role');
const { genererHTML, genererEscPos } = require('../utils/ticket-template');
const { envoyerTCP } = require('../utils/escpos');

const router = express.Router();
router.use(authMw);

// ---------------------------------------------------------------------------
// Helper : charge toutes les données nécessaires pour générer un ticket
// ---------------------------------------------------------------------------
function chargerDonneesTicket(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;

  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();

  const items = db.prepare(`
    SELECT oi.*, COALESCE(oi.nom, p.nom, 'Article') AS nom
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
    ORDER BY oi.id ASC
  `).all(orderId);

  const payments = db.prepare(
    'SELECT * FROM payments WHERE order_id = ? ORDER BY id ASC'
  ).all(orderId);

  return { business, order, items, payments };
}

// ---------------------------------------------------------------------------
// GET /api/tickets/:id/html — retourne le HTML imprimable du ticket
// ---------------------------------------------------------------------------
router.get('/:id/html', requireRole('caissier', 'serveur', 'gerant', 'admin'), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const data = chargerDonneesTicket(orderId);

  if (!data) return res.status(404).json({ error: 'Commande introuvable' });

  // La commande doit être payée pour avoir un ticket numéroté
  // On autorise aussi la prévisualisation sur les commandes ouvertes (sans numéro)
  const html = genererHTML({
    ...data,
    autoprint: req.query.auto !== '0', // ?auto=0 pour désactiver l'auto-print
  });

  // Répondre avec du HTML pur (Content-Type text/html, pas application/json)
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// ---------------------------------------------------------------------------
// POST /api/tickets/:id/imprimer — impression ESC/POS via TCP réseau
// ---------------------------------------------------------------------------
router.post('/:id/imprimer', requireRole('caissier', 'serveur', 'gerant', 'admin'), async (req, res) => {
  const orderId   = parseInt(req.params.id, 10);
  const printerId = req.body?.printer_id;

  const data = chargerDonneesTicket(orderId);
  if (!data) return res.status(404).json({ error: 'Commande introuvable' });

  // Si un printer_id est fourni, utiliser cette imprimante
  // Sinon, chercher l'imprimante par défaut (première active réseau)
  let printer;
  if (printerId) {
    printer = db.prepare('SELECT * FROM printers WHERE id = ? AND actif = 1').get(printerId);
    if (!printer) return res.status(404).json({ error: 'Imprimante introuvable' });
  } else {
    printer = db.prepare(
      "SELECT * FROM printers WHERE connexion = 'reseau' AND actif = 1 ORDER BY id LIMIT 1"
    ).get();
    if (!printer) {
      return res.status(400).json({
        error: 'Aucune imprimante réseau configurée. Utilisez l\'impression HTML via le navigateur.',
        code: 'no_printer',
      });
    }
  }

  // Vérifier que l'imprimante a bien une IP et un port TCP
  if (!printer.adresse_ip) {
    return res.status(400).json({
      error: `L'imprimante "${printer.nom}" n'a pas d'adresse IP configurée`,
      code: 'no_ip',
    });
  }

  const port = printer.port_tcp || 9100;

  try {
    const buffer = genererEscPos(data);
    await envoyerTCP(printer.adresse_ip, port, buffer);
    res.json({
      success: true,
      message: `Ticket envoyé à ${printer.nom} (${printer.adresse_ip}:${port})`,
    });
  } catch (err) {
    console.error('[tickets/imprimer]', err.message);
    res.status(502).json({
      error: `Impossible de contacter l'imprimante : ${err.message}`,
      code: 'printer_unreachable',
    });
  }
});

module.exports = router;
