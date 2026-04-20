/**
 * ============================================================================
 *  routes/factures.js — Génération de factures professionnelles (Phase 6)
 * ============================================================================
 *
 *  GET /api/factures/:orderId — retourne une page HTML de facture prête
 *                              à imprimer (window.print() côté client)
 *
 *  La facture inclut :
 *    - En-tête commerce avec ICE / IF / RC / Patente / TVA
 *    - Détail des articles avec prix HT et TVA
 *    - Informations client si rattaché
 *    - Numéro de ticket fiscal
 *    - Modes de paiement
 * ============================================================================
 */

const express = require('express');
const { db }  = require('../database');
const requireAuth = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// ---------------------------------------------------------------------------
// GET /api/factures/:orderId — génère le HTML de la facture
// ---------------------------------------------------------------------------
router.get('/:orderId', (req, res) => {
  const orderId = parseInt(req.params.orderId, 10);

  // Charger la commande
  const order = db.prepare("SELECT * FROM orders WHERE id = ? AND statut = 'payee'").get(orderId);
  if (!order) {
    return res.status(404).json({ error: 'Commande introuvable ou non payée' });
  }

  // Charger les informations du commerce
  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();

  // Charger les items
  const items = db.prepare(`
    SELECT oi.quantite, oi.prix_unitaire,
           COALESCE(oi.nom, p.nom, 'Article') AS nom
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
    ORDER BY oi.id ASC
  `).all(orderId);

  // Charger les paiements
  const paiements = db.prepare(
    'SELECT mode, montant FROM payments WHERE order_id = ?'
  ).all(orderId);

  // Charger le client si rattaché
  let client = null;
  if (order.client_id) {
    client = db.prepare(
      'SELECT nom, prenom, telephone, email FROM clients WHERE id = ?'
    ).get(order.client_id);
  }

  // Calculer le taux de TVA depuis business
  const tauxTVA = business?.taux_tva || 20;
  const devise  = business?.devise || 'MAD';

  // Formatage des modes de paiement (nom lisible)
  const MODES_LABELS = {
    especes:  'Espèces',
    carte:    'Carte bancaire',
    cheque:   'Chèque',
    virement: 'Virement',
    autre:    'Autre',
  };

  // Formatage de la date
  const datePaiement = order.paye_le
    ? new Date(order.paye_le).toLocaleString('fr-MA', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      })
    : '';

  // Lignes du tableau des articles
  const lignesItems = items.map(it => {
    const total_ttc   = it.quantite * it.prix_unitaire;
    const total_ht    = Math.round((total_ttc / (1 + tauxTVA / 100)) * 100) / 100;
    const prix_ht     = Math.round((it.prix_unitaire / (1 + tauxTVA / 100)) * 100) / 100;
    return `
      <tr>
        <td>${escHtml(it.nom)}</td>
        <td class="num">${it.quantite}</td>
        <td class="num">${prix_ht.toFixed(2)}</td>
        <td class="num">${it.prix_unitaire.toFixed(2)}</td>
        <td class="num">${total_ht.toFixed(2)}</td>
        <td class="num">${total_ttc.toFixed(2)}</td>
      </tr>`;
  }).join('');

  // Lignes paiements
  const lignesPaiements = paiements.map(p =>
    `<tr><td>${MODES_LABELS[p.mode] || p.mode}</td><td class="num">${p.montant.toFixed(2)} ${devise}</td></tr>`
  ).join('');

  // Mentions légales optionnelles
  const mentions = [
    business?.ice        ? `ICE : ${business.ice}`             : null,
    business?.if_fiscal  ? `IF : ${business.if_fiscal}`        : null,
    business?.rc         ? `RC : ${business.rc}`               : null,
    business?.patente    ? `Patente : ${business.patente}`     : null,
    business?.tva        ? `N° TVA : ${business.tva}`          : null,
  ].filter(Boolean).join(' &nbsp;|&nbsp; ');

  // Infos client
  const blocClient = client ? `
    <div class="section">
      <div class="section-title">Client</div>
      <p>${escHtml(client.prenom || '')} ${escHtml(client.nom)}</p>
      ${client.telephone ? `<p>Tél : ${escHtml(client.telephone)}</p>` : ''}
      ${client.email     ? `<p>Email : ${escHtml(client.email)}</p>`   : ''}
    </div>` : '';

  // Bloc remise / promo
  let blocRemise = '';
  if ((order.remise_montant && order.remise_montant > 0) || order.promo_code) {
    blocRemise = `
    <tr class="remise">
      <td colspan="5" style="text-align:right">
        ${order.promo_code ? `Code promo <strong>${escHtml(order.promo_code)}</strong>` : ''}
        ${order.remise_motif ? `— ${escHtml(order.remise_motif)}` : ''}
      </td>
      <td class="num">−${(order.remise_montant || 0).toFixed(2)}</td>
    </tr>`;
  }

  // ── HTML de la facture ──────────────────────────────────────────────────
  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>Facture #${order.ticket_numero} — ${escHtml(business?.nom || 'Commerce')}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; font-size: 12px; color: #111; padding: 20px; max-width: 800px; margin: auto; }
    h1   { font-size: 22px; margin-bottom: 4px; }
    h2   { font-size: 14px; font-weight: normal; color: #555; margin-bottom: 2px; }
    .entete { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 24px; }
    .entete-gauche h1 { margin-bottom: 6px; }
    .entete-droite { text-align: right; }
    .facture-numero { font-size: 20px; font-weight: bold; color: #1d4ed8; }
    .facture-date   { color: #555; margin-top: 4px; }
    .mentions { font-size: 10px; color: #666; margin-top: 6px; border-top: 1px solid #ddd; padding-top: 6px; }
    .section { margin-bottom: 16px; }
    .section-title { font-weight: bold; font-size: 11px; text-transform: uppercase; color: #888; margin-bottom: 4px; border-bottom: 1px solid #eee; padding-bottom: 2px; }
    table  { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    thead th { background: #f1f5f9; padding: 6px 8px; text-align: left; font-size: 11px; text-transform: uppercase; color: #666; }
    tbody td { padding: 5px 8px; border-bottom: 1px solid #f1f5f9; }
    .num { text-align: right; font-family: monospace; }
    .totaux-table { width: 300px; margin-left: auto; }
    .totaux-table td { padding: 4px 8px; }
    .total-ttc td { font-weight: bold; font-size: 14px; border-top: 2px solid #1d4ed8; padding-top: 8px; }
    .remise td { color: #dc2626; }
    .paiements-table { width: 250px; }
    .points-box { background: #fef3c7; border: 1px solid #fbbf24; border-radius: 6px; padding: 8px 12px; display: inline-block; margin-top: 8px; }
    .footer { text-align: center; margin-top: 24px; color: #999; font-size: 10px; border-top: 1px solid #eee; padding-top: 12px; }
    @media print {
      body { padding: 0; }
      button { display: none; }
    }
  </style>
</head>
<body>

  <!-- En-tête -->
  <div class="entete">
    <div class="entete-gauche">
      <h1>${escHtml(business?.nom || 'Commerce')}</h1>
      <h2>${escHtml(business?.activite || '')}</h2>
      ${business?.adresse ? `<p>${escHtml(business.adresse)}</p>` : ''}
      ${business?.ville   ? `<p>${escHtml(business.ville)}</p>` : ''}
      ${business?.telephone ? `<p>Tél : ${escHtml(business.telephone)}</p>` : ''}
      ${business?.email   ? `<p>${escHtml(business.email)}</p>` : ''}
      ${mentions ? `<p class="mentions">${mentions}</p>` : ''}
    </div>
    <div class="entete-droite">
      <div class="facture-numero">FACTURE N° ${order.ticket_numero}</div>
      <div class="facture-date">${datePaiement}</div>
    </div>
  </div>

  ${blocClient}

  <!-- Articles -->
  <div class="section">
    <div class="section-title">Désignation des articles</div>
    <table>
      <thead>
        <tr>
          <th>Article</th>
          <th class="num">Qté</th>
          <th class="num">PU HT</th>
          <th class="num">PU TTC</th>
          <th class="num">HT</th>
          <th class="num">TTC</th>
        </tr>
      </thead>
      <tbody>
        ${lignesItems}
        ${blocRemise}
      </tbody>
    </table>
  </div>

  <!-- Totaux -->
  <table class="totaux-table">
    <tbody>
      <tr><td>Total HT</td><td class="num">${order.total_ht.toFixed(2)} ${devise}</td></tr>
      <tr><td>TVA (${tauxTVA}%)</td><td class="num">${order.total_tva.toFixed(2)} ${devise}</td></tr>
      ${order.remise_montant > 0 ? `<tr class="remise"><td>Remise</td><td class="num">−${order.remise_montant.toFixed(2)} ${devise}</td></tr>` : ''}
      <tr class="total-ttc"><td>TOTAL TTC</td><td class="num">${order.total_ttc.toFixed(2)} ${devise}</td></tr>
    </tbody>
  </table>

  <!-- Paiements -->
  <div class="section" style="margin-top:16px">
    <div class="section-title">Règlement</div>
    <table class="paiements-table">
      <tbody>${lignesPaiements}</tbody>
    </table>
  </div>

  <!-- Points fidélité -->
  ${order.points_gagnes > 0 ? `
  <div>
    <div class="points-box">
      🌟 Points fidélité gagnés sur cette facture : <strong>+${order.points_gagnes}</strong>
    </div>
  </div>` : ''}

  <div class="footer">
    Merci pour votre confiance — ${escHtml(business?.nom || '')}
  </div>

  <script>window.onload = () => window.print();</script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = router;
