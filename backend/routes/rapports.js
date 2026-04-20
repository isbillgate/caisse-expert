/**
 * rapports.js — Rapports Z, rapports journaliers et exports (Phase 5)
 *
 * Rapport Z = clôture d'un shift : CA, ventilation par mode, nb tickets,
 *             top produits, annulations.
 * Export CSV généré côté serveur (pas de dépendance npm).
 */

const express     = require('express');
const router      = express.Router();
const { db }      = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole    = require('../middleware/role');

router.use(authMiddleware);
router.use(requireRole('admin', 'gerant'));

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Construit le rapport complet d'une journée donnée (YYYY-MM-DD). */
function rapportJour(date) {
  // Totaux globaux
  const totaux = db.prepare(`
    SELECT
      COUNT(*)                     AS nb_tickets,
      COALESCE(SUM(total_ttc), 0)  AS ca_ttc,
      COALESCE(SUM(total_ht),  0)  AS ca_ht,
      COALESCE(SUM(total_tva), 0)  AS ca_tva,
      COALESCE(AVG(total_ttc), 0)  AS ticket_moyen
    FROM orders
    WHERE statut = 'payee' AND date(paye_le) = ?
  `).get(date);

  // Ventilation par mode de paiement
  const ventilation = db.prepare(`
    SELECT p.mode, COALESCE(SUM(p.montant), 0) AS total, COUNT(*) AS nb
    FROM payments p
    JOIN orders o ON o.id = p.order_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    GROUP BY p.mode
    ORDER BY total DESC
  `).all(date);

  // Top 10 produits du jour
  const topProduits = db.prepare(`
    SELECT
      COALESCE(oi.nom, pr.nom, 'Article supprimé') AS nom,
      SUM(oi.quantite)                              AS quantite_vendue,
      SUM(oi.quantite * oi.prix_unitaire)           AS ca_ttc
    FROM order_items oi
    JOIN orders o  ON o.id  = oi.order_id
    LEFT JOIN products pr ON pr.id = oi.product_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    GROUP BY COALESCE(oi.nom, pr.nom)
    ORDER BY quantite_vendue DESC
    LIMIT 10
  `).all(date);

  // Annulations du jour
  const { nb_annulations } = db.prepare(`
    SELECT COUNT(*) AS nb_annulations FROM orders
    WHERE statut = 'annulee' AND date(cree_le) = ?
  `).get(date);

  // Liste des tickets (résumé)
  const tickets = db.prepare(`
    SELECT o.id, o.ticket_numero, o.total_ttc, o.paye_le, o.table_id, o.guest_nom,
           u.prenom || ' ' || u.nom AS caissier
    FROM orders o
    LEFT JOIN users u ON u.id = o.user_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    ORDER BY o.paye_le ASC
  `).all(date);

  // Shifts du jour
  const shifts = db.prepare(`
    SELECT s.*, u.prenom || ' ' || u.nom AS caissier_nom
    FROM shifts s
    LEFT JOIN users u ON u.id = s.user_id
    WHERE date(s.ouverture) = ?
    ORDER BY s.ouverture ASC
  `).all(date);

  // Infos commerce
  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();

  return {
    date,
    business,
    totaux: {
      nb_tickets:    totaux.nb_tickets,
      ca_ttc:        Math.round(totaux.ca_ttc * 100) / 100,
      ca_ht:         Math.round(totaux.ca_ht  * 100) / 100,
      ca_tva:        Math.round(totaux.ca_tva * 100) / 100,
      ticket_moyen:  Math.round(totaux.ticket_moyen * 100) / 100,
      nb_annulations,
    },
    ventilation,
    top_produits: topProduits,
    tickets,
    shifts,
  };
}

/** Construit le rapport complet d'un shift. */
function rapportShift(shiftId) {
  const shift = db.prepare(`
    SELECT s.*, u.prenom || ' ' || u.nom AS caissier_nom
    FROM shifts s LEFT JOIN users u ON u.id = s.user_id
    WHERE s.id = ?
  `).get(shiftId);
  if (!shift) return null;

  // Commandes payées pendant ce shift
  // On utilise l'heure d'ouverture et de fermeture du shift
  const fin = shift.fermeture || "datetime('now')";
  const totaux = db.prepare(`
    SELECT
      COUNT(*)                     AS nb_tickets,
      COALESCE(SUM(total_ttc), 0)  AS ca_ttc,
      COALESCE(SUM(total_ht),  0)  AS ca_ht,
      COALESCE(SUM(total_tva), 0)  AS ca_tva,
      COALESCE(AVG(total_ttc), 0)  AS ticket_moyen
    FROM orders
    WHERE statut = 'payee'
      AND paye_le BETWEEN ? AND COALESCE(?, datetime('now'))
  `).get(shift.ouverture, shift.fermeture);

  const ventilation = db.prepare(`
    SELECT p.mode, COALESCE(SUM(p.montant), 0) AS total, COUNT(*) AS nb
    FROM payments p
    JOIN orders o ON o.id = p.order_id
    WHERE o.statut = 'payee'
      AND o.paye_le BETWEEN ? AND COALESCE(?, datetime('now'))
    GROUP BY p.mode
    ORDER BY total DESC
  `).all(shift.ouverture, shift.fermeture);

  const topProduits = db.prepare(`
    SELECT
      COALESCE(oi.nom, pr.nom, 'Article') AS nom,
      SUM(oi.quantite)                    AS quantite_vendue,
      SUM(oi.quantite * oi.prix_unitaire) AS ca_ttc
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products pr ON pr.id = oi.product_id
    WHERE o.statut = 'payee'
      AND o.paye_le BETWEEN ? AND COALESCE(?, datetime('now'))
    GROUP BY COALESCE(oi.nom, pr.nom)
    ORDER BY quantite_vendue DESC
    LIMIT 10
  `).all(shift.ouverture, shift.fermeture);

  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();

  return {
    shift,
    business,
    totaux: {
      nb_tickets:   totaux.nb_tickets,
      ca_ttc:       Math.round(totaux.ca_ttc * 100) / 100,
      ca_ht:        Math.round(totaux.ca_ht  * 100) / 100,
      ca_tva:       Math.round(totaux.ca_tva * 100) / 100,
      ticket_moyen: Math.round(totaux.ticket_moyen * 100) / 100,
      fond_caisse:  shift.fond_caisse || 0,
    },
    ventilation,
    top_produits: topProduits,
  };
}

// ── GET /api/rapports/journalier ─────────────────────────────────────────────
router.get('/journalier', (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  res.json(rapportJour(date));
});

// ── GET /api/rapports/journalier/export-csv ──────────────────────────────────
// Génère un CSV du rapport journalier téléchargeable directement.
router.get('/journalier/export-csv', (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const r    = rapportJour(date);

  // On construit le CSV à la main (pas de dépendance externe)
  const lignes = [];

  // En-tête
  lignes.push(`"Rapport journalier — ${r.business?.nom || 'Caisse-Expert'}"`);
  lignes.push(`"Date";"${date}"`);
  lignes.push(`"Généré le";"${new Date().toLocaleString('fr-FR')}"`);
  lignes.push('');

  // Totaux
  lignes.push('"TOTAUX"');
  lignes.push('"Nb tickets";"CA HT";"TVA";"CA TTC";"Ticket moyen";"Annulations"');
  lignes.push(
    `${r.totaux.nb_tickets};${r.totaux.ca_ht.toFixed(2)};` +
    `${r.totaux.ca_tva.toFixed(2)};${r.totaux.ca_ttc.toFixed(2)};` +
    `${r.totaux.ticket_moyen.toFixed(2)};${r.totaux.nb_annulations}`
  );
  lignes.push('');

  // Ventilation
  lignes.push('"VENTILATION PAR MODE DE PAIEMENT"');
  lignes.push('"Mode";"Total MAD";"Nb transactions"');
  for (const v of r.ventilation) {
    lignes.push(`"${v.mode}";${Number(v.total).toFixed(2)};${v.nb}`);
  }
  lignes.push('');

  // Top produits
  lignes.push('"TOP PRODUITS"');
  lignes.push('"Produit";"Qté vendue";"CA TTC"');
  for (const p of r.top_produits) {
    lignes.push(`"${p.nom}";${Number(p.quantite_vendue)};${Number(p.ca_ttc).toFixed(2)}`);
  }
  lignes.push('');

  // Tickets
  lignes.push('"LISTE DES TICKETS"');
  lignes.push('"N° Ticket";"Heure";"Total TTC";"Caissier"');
  for (const t of r.tickets) {
    lignes.push(
      `${t.ticket_numero};"${(t.paye_le || '').slice(0, 16)}";` +
      `${Number(t.total_ttc).toFixed(2)};"${t.caissier || ''}"`
    );
  }

  const csv = lignes.join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rapport-${date}.csv"`);
  // BOM UTF-8 pour Excel (évite les problèmes d'encodage des accents)
  res.send('\uFEFF' + csv);
});

// ── GET /api/rapports/shifts ─────────────────────────────────────────────────
// Liste des 30 derniers shifts avec résumé
router.get('/shifts', (req, res) => {
  const shifts = db.prepare(`
    SELECT
      s.*,
      u.prenom || ' ' || u.nom AS caissier_nom,
      (SELECT COUNT(*) FROM orders o
       WHERE o.statut = 'payee'
         AND o.paye_le BETWEEN s.ouverture AND COALESCE(s.fermeture, datetime('now'))
      ) AS nb_tickets,
      (SELECT COALESCE(SUM(o.total_ttc), 0) FROM orders o
       WHERE o.statut = 'payee'
         AND o.paye_le BETWEEN s.ouverture AND COALESCE(s.fermeture, datetime('now'))
      ) AS ca_ttc
    FROM shifts s
    LEFT JOIN users u ON u.id = s.user_id
    ORDER BY s.ouverture DESC
    LIMIT 30
  `).all();

  res.json({ shifts });
});

// ── GET /api/rapports/shifts/:id ─────────────────────────────────────────────
// Rapport Z détaillé d'un shift spécifique
router.get('/shifts/:id', (req, res) => {
  const rapport = rapportShift(parseInt(req.params.id, 10));
  if (!rapport) return res.status(404).json({ error: 'Shift introuvable' });
  res.json(rapport);
});

// ── GET /api/rapports/periode ────────────────────────────────────────────────
// Rapport sur une période (debut et fin en YYYY-MM-DD)
router.get('/periode', (req, res) => {
  const debut = req.query.debut || new Date().toISOString().slice(0, 10);
  const fin   = req.query.fin   || new Date().toISOString().slice(0, 10);

  const totaux = db.prepare(`
    SELECT
      COUNT(*)                     AS nb_tickets,
      COALESCE(SUM(total_ttc), 0)  AS ca_ttc,
      COALESCE(SUM(total_ht),  0)  AS ca_ht,
      COALESCE(SUM(total_tva), 0)  AS ca_tva,
      COALESCE(AVG(total_ttc), 0)  AS ticket_moyen
    FROM orders
    WHERE statut = 'payee'
      AND date(paye_le) BETWEEN ? AND ?
  `).get(debut, fin);

  const ventilation = db.prepare(`
    SELECT p.mode, COALESCE(SUM(p.montant), 0) AS total
    FROM payments p
    JOIN orders o ON o.id = p.order_id
    WHERE o.statut = 'payee' AND date(o.paye_le) BETWEEN ? AND ?
    GROUP BY p.mode ORDER BY total DESC
  `).all(debut, fin);

  const parJour = db.prepare(`
    SELECT date(paye_le) AS jour, COUNT(*) AS nb, COALESCE(SUM(total_ttc), 0) AS ca
    FROM orders
    WHERE statut = 'payee' AND date(paye_le) BETWEEN ? AND ?
    GROUP BY jour ORDER BY jour ASC
  `).all(debut, fin);

  const topProduits = db.prepare(`
    SELECT
      COALESCE(oi.nom, pr.nom, 'Article') AS nom,
      SUM(oi.quantite)                    AS quantite_vendue,
      SUM(oi.quantite * oi.prix_unitaire) AS ca_ttc
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products pr ON pr.id = oi.product_id
    WHERE o.statut = 'payee' AND date(o.paye_le) BETWEEN ? AND ?
    GROUP BY COALESCE(oi.nom, pr.nom)
    ORDER BY quantite_vendue DESC LIMIT 15
  `).all(debut, fin);

  res.json({
    debut, fin,
    totaux: {
      nb_tickets:   totaux.nb_tickets,
      ca_ttc:       Math.round(totaux.ca_ttc * 100) / 100,
      ca_ht:        Math.round(totaux.ca_ht  * 100) / 100,
      ca_tva:       Math.round(totaux.ca_tva * 100) / 100,
      ticket_moyen: Math.round(totaux.ticket_moyen * 100) / 100,
    },
    ventilation,
    par_jour:     parJour,
    top_produits: topProduits,
  });
});

module.exports = router;
