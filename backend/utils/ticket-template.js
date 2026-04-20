/**
 * ============================================================================
 *  backend/utils/ticket-template.js — Génération du ticket de caisse
 * ============================================================================
 *
 *  Deux formats générés à partir des mêmes données :
 *
 *  1. HTML (pour impression navigateur via window.print())
 *     Rendu en CSS @media print, largeur 80mm, police monospace.
 *     Inclut un bouton "Imprimer" et un auto-print JS optionnel.
 *
 *  2. ESC/POS (pour imprimante thermique réseau via TCP)
 *     Utilise la classe EscPos de escpos.js.
 *
 *  Mentions légales Maroc sur le ticket :
 *    - Nom + activité + adresse + ville
 *    - ICE, IF, RC, Patente, TVA (si renseignés)
 *    - Numéro de ticket et date
 *    - Taux TVA et montant HT + TVA + TTC
 * ============================================================================
 */

const { EscPos } = require('./escpos');

/**
 * Génère le HTML complet d'un ticket de caisse imprimable.
 *
 * @param {object} params
 * @param {object} params.business   — ligne de la table business
 * @param {object} params.order      — ligne de la table orders
 * @param {Array}  params.items      — lignes order_items avec .nom
 * @param {Array}  params.payments   — lignes payments
 * @param {boolean} params.autoprint — true = window.print() au chargement
 * @returns {string} — HTML complet
 */
function genererHTML({ business, order, items, payments, autoprint = true }) {
  const date = new Date(order.paye_le || order.cree_le);
  const dateStr = date.toLocaleDateString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
  const heureStr = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  // Mentions légales (n'afficher que ce qui est renseigné)
  const mentions = [];
  if (business.ice)      mentions.push(`ICE : ${business.ice}`);
  if (business.if_fiscal) mentions.push(`IF : ${business.if_fiscal}`);
  if (business.rc)       mentions.push(`RC : ${business.rc}`);
  if (business.patente)  mentions.push(`Patente : ${business.patente}`);
  if (business.tva)      mentions.push(`N° TVA : ${business.tva}`);

  // Lignes d'articles
  const lignesItems = items.map(item => {
    const nomTronque = (item.nom || 'Article').substring(0, 22).padEnd(22);
    const qte    = String(item.quantite).padStart(3);
    const pu     = Number(item.prix_unitaire).toFixed(2).padStart(7);
    const total  = (item.quantite * item.prix_unitaire).toFixed(2).padStart(8);
    return `<tr>
      <td class="art">${nomTronque}</td>
      <td class="nb">${qte}</td>
      <td class="px">${pu}</td>
      <td class="tot">${total}</td>
    </tr>`;
  }).join('');

  // Lignes de paiement
  const MODES = { especes: 'Espèces', carte: 'Carte', cheque: 'Chèque', virement: 'Virement', autre: 'Autre' };
  const lignesPaiements = payments.map(p =>
    `<tr><td colspan="3" class="mode">${MODES[p.mode] || p.mode}</td><td class="tot">${Number(p.montant).toFixed(2)}</td></tr>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>Ticket N°${order.ticket_numero || '—'}</title>
  <style>
    /* ── Reset + dimensions ticket thermique 80mm ── */
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: 11px;
      width: 80mm;
      margin: 0 auto;
      padding: 4mm;
      color: #000;
      background: #fff;
    }
    h1 { font-size: 15px; text-align: center; margin-bottom: 2px; }
    .centre { text-align: center; }
    .droite  { text-align: right; }
    .petit   { font-size: 9px; }
    hr { border: none; border-top: 1px dashed #000; margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; }
    th { font-size: 9px; border-bottom: 1px solid #000; padding-bottom: 2px; }
    .art { width: 50%; }
    .nb  { width: 10%; text-align: center; }
    .px  { width: 18%; text-align: right; }
    .tot { width: 22%; text-align: right; font-weight: bold; }
    .mode { padding-left: 4px; }
    .total-ligne { font-size: 13px; font-weight: bold; }
    .merci { text-align: center; margin-top: 6px; font-style: italic; }
    /* Masquer le bouton à l'impression */
    @media print {
      .btn-print { display: none !important; }
      body { width: 100%; padding: 0; }
    }
    .btn-print {
      display: block;
      width: 100%;
      margin: 8px 0;
      padding: 8px;
      background: #2563eb;
      color: white;
      border: none;
      border-radius: 6px;
      font-size: 14px;
      cursor: pointer;
    }
  </style>
</head>
<body>

  <!-- Bouton impression (masqué à l'impression) -->
  <button class="btn-print" onclick="window.print()">🖨️ Imprimer</button>

  <!-- En-tête commerce -->
  <h1>${business.nom || 'Commerce'}</h1>
  ${business.adresse ? `<p class="centre petit">${business.adresse}${business.ville ? ' — ' + business.ville : ''}</p>` : ''}
  ${business.telephone ? `<p class="centre petit">Tél : ${business.telephone}</p>` : ''}

  <hr>

  <!-- Mentions légales Maroc -->
  ${mentions.length ? `<div class="petit centre">${mentions.join(' | ')}</div><hr>` : ''}

  <!-- Numéro et date -->
  <table class="petit">
    <tr>
      <td>Ticket N° <strong>${order.ticket_numero || '—'}</strong></td>
      <td class="droite">${dateStr} ${heureStr}</td>
    </tr>
  </table>

  <hr>

  <!-- Articles -->
  <table>
    <thead>
      <tr>
        <th class="art">Article</th>
        <th class="nb">Qté</th>
        <th class="px">P.U.</th>
        <th class="tot">Total</th>
      </tr>
    </thead>
    <tbody>
      ${lignesItems}
    </tbody>
  </table>

  <hr>

  <!-- Totaux -->
  <table class="petit">
    <tr>
      <td colspan="3">Total HT</td>
      <td class="tot">${Number(order.total_ht || 0).toFixed(2)}</td>
    </tr>
    <tr>
      <td colspan="3">TVA ${business.taux_tva || 20}%</td>
      <td class="tot">${Number(order.total_tva || 0).toFixed(2)}</td>
    </tr>
  </table>
  <table>
    <tr class="total-ligne">
      <td colspan="3">TOTAL TTC</td>
      <td class="tot">${Number(order.total_ttc || 0).toFixed(2)} MAD</td>
    </tr>
  </table>

  <hr>

  <!-- Paiements -->
  <table class="petit">
    <thead><tr><th colspan="3">Mode</th><th class="tot">Montant</th></tr></thead>
    <tbody>${lignesPaiements}</tbody>
  </table>

  <hr>

  <p class="merci">Merci de votre visite !</p>
  <p class="centre petit" style="margin-top:4px">Caisse-Expert</p>

  <!-- Espace pour déchirer proprement -->
  <div style="height:10mm"></div>

  ${autoprint ? '<script>window.onload = () => setTimeout(() => window.print(), 400);<\/script>' : ''}
</body>
</html>`;
}

/**
 * Génère un buffer ESC/POS pour impression thermique directe.
 *
 * @param {object} params — même structure que genererHTML
 * @returns {Buffer}
 */
function genererEscPos({ business, order, items, payments }) {
  const ep = new EscPos();
  const LARGEUR = 32; // colonnes pour papier 80mm en police normale

  const date = new Date(order.paye_le || order.cree_le);
  const dateStr = `${date.toLocaleDateString('fr-FR')} ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

  ep.init()
    // En-tête
    .aligner('centre').taille('grand').gras(true)
    .texte(business.nom || 'Commerce').sautLigne()
    .taille('normal').gras(false)
    .texte(business.adresse || '').sautLigne()
    .texte(business.telephone ? `Tel: ${business.telephone}` : '').sautLigne()
    .separateur(LARGEUR)

    // Mentions légales
    .taille('normal');

  if (business.ice) ep.texte(`ICE: ${business.ice}`).sautLigne();
  if (business.if_fiscal) ep.texte(`IF: ${business.if_fiscal}`).sautLigne();

  ep.separateur(LARGEUR)
    // Numéro et date
    .aligner('gauche')
    .ligneDeuxColonnes(`Ticket N${order.ticket_numero || '-'}`, dateStr, LARGEUR)
    .separateur(LARGEUR);

  // En-têtes colonnes articles
  ep.texte('Article              Qte   Total').sautLigne()
    .separateur(LARGEUR);

  // Articles
  for (const item of items) {
    const nom = (item.nom || 'Article').substring(0, 20).padEnd(20);
    const qte = String(item.quantite).padStart(3);
    const tot = (item.quantite * item.prix_unitaire).toFixed(2).padStart(8);
    ep.texte(`${nom}${qte} ${tot}`).sautLigne();
  }

  ep.separateur(LARGEUR)
    // Totaux
    .ligneDeuxColonnes('Total HT', `${Number(order.total_ht || 0).toFixed(2)} MAD`, LARGEUR)
    .ligneDeuxColonnes(`TVA ${business.taux_tva || 20}%`, `${Number(order.total_tva || 0).toFixed(2)} MAD`, LARGEUR)
    .separateur(LARGEUR)
    .gras(true).taille('grand')
    .ligneDeuxColonnes('TOTAL TTC', `${Number(order.total_ttc || 0).toFixed(2)} MAD`, LARGEUR)
    .taille('normal').gras(false)
    .separateur(LARGEUR);

  // Paiements
  const MODES = { especes: 'Especes', carte: 'Carte', cheque: 'Cheque', virement: 'Virt.', autre: 'Autre' };
  for (const p of payments) {
    ep.ligneDeuxColonnes(MODES[p.mode] || p.mode, `${Number(p.montant).toFixed(2)} MAD`, LARGEUR);
  }

  ep.separateur(LARGEUR)
    .aligner('centre')
    .texte('Merci de votre visite !').sautLigne()
    .texte('Caisse-Expert').sautLigne()
    .avancer(4)
    .couper();

  return ep.buffer();
}

module.exports = { genererHTML, genererEscPos };
