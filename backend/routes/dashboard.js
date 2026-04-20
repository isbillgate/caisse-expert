/**
 * ============================================================================
 *  routes/dashboard.js — Tableau de bord statistique (Phase 7)
 * ============================================================================
 *
 *  GET /api/dashboard/resume        KPI du jour (ou ?date=YYYY-MM-DD)
 *  GET /api/dashboard/par-heure     Ventes par tranche horaire (graphique)
 *  GET /api/dashboard/par-categorie Ventilation CA par catégorie
 *  GET /api/dashboard/par-employe   CA et nb tickets par caissier
 *  GET /api/dashboard/top-produits  Top 10 produits les plus vendus
 *  GET /api/dashboard/evolution     Évolution CA sur N jours (par défaut 30)
 *  GET /api/dashboard/live          Données temps réel : commandes ouvertes,
 *                                   tables occupées, shifts ouverts, alertes stock
 * ============================================================================
 */

const express = require('express');
const { db }  = require('../database');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = express.Router();
router.use(requireAuth);

// Les routes stats sont réservées admin + gérant
// Sauf /live qui est accessible aux caissiers (badge shift dans l'accueil)
const ROLES_STATS = ['admin', 'gerant'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function dateLocale() {
  return new Date().toISOString().slice(0, 10);
}

function arrondir(v) {
  return Math.round((v || 0) * 100) / 100;
}

// ---------------------------------------------------------------------------
// GET /api/dashboard/resume — KPI du jour
// ---------------------------------------------------------------------------
router.get('/resume', requireRole(...ROLES_STATS), (req, res) => {
  const date = req.query.date || dateLocale();

  const { nb_commandes_payees, ca_ttc, ticket_moyen } = db.prepare(`
    SELECT
      COUNT(*)          AS nb_commandes_payees,
      COALESCE(SUM(total_ttc), 0) AS ca_ttc,
      COALESCE(AVG(total_ttc), 0) AS ticket_moyen
    FROM orders
    WHERE statut = 'payee' AND date(paye_le) = ?
  `).get(date);

  const { ca_especes } = db.prepare(`
    SELECT COALESCE(SUM(p.montant), 0) AS ca_especes
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.mode = 'especes' AND o.statut = 'payee' AND date(o.paye_le) = ?
  `).get(date);

  const { ca_carte } = db.prepare(`
    SELECT COALESCE(SUM(p.montant), 0) AS ca_carte
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.mode = 'carte' AND o.statut = 'payee' AND date(o.paye_le) = ?
  `).get(date);

  const { ca_autres } = db.prepare(`
    SELECT COALESCE(SUM(p.montant), 0) AS ca_autres
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.mode NOT IN ('especes','carte') AND o.statut = 'payee' AND date(o.paye_le) = ?
  `).get(date);

  const { nb_annulations } = db.prepare(`
    SELECT COUNT(*) AS nb_annulations FROM orders
    WHERE statut = 'annulee' AND date(cree_le) = ?
  `).get(date);

  const { nb_articles } = db.prepare(`
    SELECT COALESCE(SUM(oi.quantite), 0) AS nb_articles
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
  `).get(date);

  const { nb_clients_servis } = db.prepare(`
    SELECT COUNT(DISTINCT client_id) AS nb_clients_servis
    FROM orders
    WHERE statut = 'payee' AND client_id IS NOT NULL AND date(paye_le) = ?
  `).get(date);

  // Comparaison J-1
  const dateJ1 = new Date(date);
  dateJ1.setDate(dateJ1.getDate() - 1);
  const dateJ1Str = dateJ1.toISOString().slice(0, 10);

  const j1 = db.prepare(`
    SELECT COALESCE(SUM(total_ttc), 0) AS ca_ttc, COUNT(*) AS nb
    FROM orders WHERE statut = 'payee' AND date(paye_le) = ?
  `).get(dateJ1Str);

  const evol_ca = j1.ca_ttc > 0
    ? Math.round(((ca_ttc - j1.ca_ttc) / j1.ca_ttc) * 100)
    : null;

  const { nb_shifts_ouverts } = db.prepare(
    'SELECT COUNT(*) AS nb_shifts_ouverts FROM shifts WHERE fermeture IS NULL'
  ).get();

  res.json({
    date,
    nb_commandes_payees,
    ca_ttc:         arrondir(ca_ttc),
    ca_especes:     arrondir(ca_especes),
    ca_carte:       arrondir(ca_carte),
    ca_autres:      arrondir(ca_autres),
    ticket_moyen:   arrondir(ticket_moyen),
    nb_annulations,
    nb_articles,
    nb_clients_servis,
    evol_ca,           // % évolution vs J-1 (null si pas de données J-1)
    ca_j1:          arrondir(j1.ca_ttc),
    shift_ouvert:   nb_shifts_ouverts > 0,
  });
});

// ---------------------------------------------------------------------------
// GET /api/dashboard/par-heure — ventes par tranche horaire (0→23h)
// ---------------------------------------------------------------------------
router.get('/par-heure', requireRole(...ROLES_STATS), (req, res) => {
  const date = req.query.date || dateLocale();

  const rows = db.prepare(`
    SELECT
      CAST(strftime('%H', paye_le) AS INTEGER) AS heure,
      COUNT(*)                                  AS nb_tickets,
      COALESCE(SUM(total_ttc), 0)               AS ca_ttc
    FROM orders
    WHERE statut = 'payee' AND date(paye_le) = ?
    GROUP BY heure
    ORDER BY heure ASC
  `).all(date);

  // Remplir les 24 heures même si ventes nulles
  const parHeure = Array.from({ length: 24 }, (_, h) => {
    const row = rows.find(r => r.heure === h);
    return {
      heure: h,
      label: `${String(h).padStart(2, '0')}h`,
      nb_tickets: row?.nb_tickets || 0,
      ca_ttc:     arrondir(row?.ca_ttc || 0),
    };
  });

  res.json({ date, par_heure: parHeure });
});

// ---------------------------------------------------------------------------
// GET /api/dashboard/par-categorie — ventilation CA par catégorie
// ---------------------------------------------------------------------------
router.get('/par-categorie', requireRole(...ROLES_STATS), (req, res) => {
  const date = req.query.date || dateLocale();

  const rows = db.prepare(`
    SELECT
      c.nom         AS categorie,
      c.couleur     AS couleur,
      COALESCE(SUM(oi.quantite * oi.prix_unitaire), 0) AS ca_ttc,
      COALESCE(SUM(oi.quantite), 0) AS nb_articles
    FROM order_items oi
    JOIN orders o       ON o.id = oi.order_id
    JOIN products p     ON p.id = oi.product_id
    JOIN categories c   ON c.id = p.category_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    GROUP BY c.id
    ORDER BY ca_ttc DESC
  `).all(date);

  const total = rows.reduce((s, r) => s + r.ca_ttc, 0);
  const parCategorie = rows.map(r => ({
    ...r,
    ca_ttc:  arrondir(r.ca_ttc),
    pourcent: total > 0 ? Math.round((r.ca_ttc / total) * 100) : 0,
  }));

  res.json({ date, par_categorie: parCategorie, total_ttc: arrondir(total) });
});

// ---------------------------------------------------------------------------
// GET /api/dashboard/par-employe — CA et tickets par caissier
// ---------------------------------------------------------------------------
router.get('/par-employe', requireRole(...ROLES_STATS), (req, res) => {
  const date = req.query.date || dateLocale();

  const rows = db.prepare(`
    SELECT
      u.prenom || ' ' || u.nom AS employe,
      u.role,
      COUNT(o.id)              AS nb_tickets,
      COALESCE(SUM(o.total_ttc), 0) AS ca_ttc,
      COALESCE(AVG(o.total_ttc), 0) AS ticket_moyen
    FROM orders o
    JOIN users u ON u.id = o.user_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    GROUP BY o.user_id
    ORDER BY ca_ttc DESC
  `).all(date);

  res.json({
    date,
    par_employe: rows.map(r => ({
      ...r,
      ca_ttc:       arrondir(r.ca_ttc),
      ticket_moyen: arrondir(r.ticket_moyen),
    })),
  });
});

// ---------------------------------------------------------------------------
// GET /api/dashboard/top-produits — top N produits par CA
// ---------------------------------------------------------------------------
router.get('/top-produits', requireRole(...ROLES_STATS), (req, res) => {
  const date    = req.query.date || dateLocale();
  const limite  = Math.min(20, parseInt(req.query.n, 10) || 10);
  const periode = req.query.periode || 'jour'; // 'jour' | 'semaine' | 'mois'

  let conditionDate;
  if (periode === 'semaine') {
    conditionDate = "date(o.paye_le) >= date('now', '-7 days')";
  } else if (periode === 'mois') {
    conditionDate = "date(o.paye_le) >= date('now', '-30 days')";
  } else {
    conditionDate = `date(o.paye_le) = '${date}'`;
  }

  const rows = db.prepare(`
    SELECT
      COALESCE(oi.nom, p.nom, 'Article supprimé') AS produit,
      c.nom   AS categorie,
      c.couleur AS couleur,
      COALESCE(SUM(oi.quantite), 0)              AS qte_vendue,
      COALESCE(SUM(oi.quantite * oi.prix_unitaire), 0) AS ca_ttc
    FROM order_items oi
    JOIN orders o     ON o.id = oi.order_id
    LEFT JOIN products p   ON p.id = oi.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE o.statut = 'payee' AND ${conditionDate}
    GROUP BY oi.product_id
    ORDER BY ca_ttc DESC
    LIMIT ?
  `).all(limite);

  res.json({
    date,
    periode,
    top_produits: rows.map(r => ({ ...r, ca_ttc: arrondir(r.ca_ttc) })),
  });
});

// ---------------------------------------------------------------------------
// GET /api/dashboard/evolution — CA par jour sur N jours
// ---------------------------------------------------------------------------
router.get('/evolution', requireRole(...ROLES_STATS), (req, res) => {
  const jours = Math.min(90, parseInt(req.query.jours, 10) || 30);

  const rows = db.prepare(`
    SELECT
      date(paye_le)             AS jour,
      COUNT(*)                  AS nb_tickets,
      COALESCE(SUM(total_ttc), 0) AS ca_ttc
    FROM orders
    WHERE statut = 'payee'
      AND date(paye_le) >= date('now', ? || ' days')
    GROUP BY jour
    ORDER BY jour ASC
  `).all(`-${jours}`);

  // Construire tableau avec tous les jours (même si CA = 0)
  const evolution = [];
  const today = new Date();
  for (let i = jours - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const jourStr = d.toISOString().slice(0, 10);
    const row = rows.find(r => r.jour === jourStr);
    evolution.push({
      jour:       jourStr,
      nb_tickets: row?.nb_tickets || 0,
      ca_ttc:     arrondir(row?.ca_ttc || 0),
    });
  }

  // Totaux de la période
  const ca_total = evolution.reduce((s, r) => s + r.ca_ttc, 0);
  const nb_total = evolution.reduce((s, r) => s + r.nb_tickets, 0);

  res.json({ jours, evolution, ca_total: arrondir(ca_total), nb_total });
});

// ---------------------------------------------------------------------------
// GET /api/dashboard/live — données temps réel (tous rôles authentifiés)
// Léger : pas d'agrégations lourdes, juste l'état actuel du système
// ---------------------------------------------------------------------------
router.get('/live', (req, res) => {
  // Commandes ouvertes (en attente de paiement)
  const { nb_ouvertes } = db.prepare(
    "SELECT COUNT(*) AS nb_ouvertes FROM orders WHERE statut IN ('ouverte','envoyee','prete')"
  ).get();

  // Tables occupées
  const { nb_tables_occupees } = db.prepare(
    "SELECT COUNT(*) AS nb_tables_occupees FROM tables WHERE statut = 'occupee' AND actif = 1"
  ).get();

  // Shifts ouverts
  const shifts = db.prepare(`
    SELECT s.id, u.prenom || ' ' || u.nom AS caissier, s.ouverture
    FROM shifts s JOIN users u ON u.id = s.user_id
    WHERE s.fermeture IS NULL
  `).all();

  // Alertes stock (produits en rupture ou alerte)
  const { nb_ruptures } = db.prepare(
    "SELECT COUNT(*) AS nb_ruptures FROM products WHERE actif = 1 AND stock <= 0 AND stock_mini > 0"
  ).get();
  const { nb_alertes } = db.prepare(
    "SELECT COUNT(*) AS nb_alertes FROM products WHERE actif = 1 AND stock > 0 AND stock <= stock_mini AND stock_mini > 0"
  ).get();

  // CA du jour (rapide)
  const { ca_jour } = db.prepare(`
    SELECT COALESCE(SUM(total_ttc), 0) AS ca_jour FROM orders
    WHERE statut = 'payee' AND date(paye_le) = date('now')
  `).get();

  res.json({
    nb_ouvertes,
    nb_tables_occupees,
    shifts_ouverts:     shifts,
    nb_shifts:          shifts.length,
    nb_ruptures,
    nb_alertes_stock:   nb_alertes,
    ca_jour:            arrondir(ca_jour),
  });
});

module.exports = router;
