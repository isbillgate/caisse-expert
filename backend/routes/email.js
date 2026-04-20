/**
 * email.js — Configuration SMTP et envoi de rapports par email (Phase 5)
 *
 * Utilise nodemailer. La configuration SMTP est stockée dans la table
 * email_config (une seule ligne id=1). Le mot de passe est stocké
 * en clair en base (usage local LAN — à chiffrer en production cloud).
 */

const express      = require('express');
const router       = express.Router();
const nodemailer   = require('nodemailer');
const { db }       = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole    = require('../middleware/role');

router.use(authMiddleware);
router.use(requireRole('admin', 'gerant'));

// ── Helper : créer le transporteur nodemailer depuis la config en base ────────
function creerTransporteur(config) {
  return nodemailer.createTransport({
    host:   config.smtp_host,
    port:   config.smtp_port || 587,
    secure: config.smtp_port === 465, // true seulement pour port 465 (SSL)
    auth: {
      user: config.smtp_user,
      pass: config.smtp_pass,
    },
    tls: {
      // Accepter les certificats auto-signés (usage LAN / intranet)
      rejectUnauthorized: false,
    },
  });
}

// ── Helper : générer le corps HTML du rapport journalier ─────────────────────
function genererHtmlRapport(rapport, date) {
  const b  = rapport.business || {};
  const t  = rapport.totaux   || {};
  const v  = rapport.ventilation || [];
  const tp = rapport.top_produits || [];

  const ventilationHtml = v.map(x => `
    <tr>
      <td style="padding:4px 8px;border:1px solid #e5e7eb">${x.mode}</td>
      <td style="padding:4px 8px;border:1px solid #e5e7eb;text-align:right">
        <strong>${Number(x.total).toFixed(2)} MAD</strong>
      </td>
      <td style="padding:4px 8px;border:1px solid #e5e7eb;text-align:center">${x.nb}</td>
    </tr>`).join('');

  const topHtml = tp.slice(0, 5).map((p, i) => `
    <tr>
      <td style="padding:4px 8px;border:1px solid #e5e7eb">${i + 1}. ${p.nom}</td>
      <td style="padding:4px 8px;border:1px solid #e5e7eb;text-align:center">${Number(p.quantite_vendue)} x</td>
      <td style="padding:4px 8px;border:1px solid #e5e7eb;text-align:right">${Number(p.ca_ttc).toFixed(2)} MAD</td>
    </tr>`).join('');

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"></head>
<body style="font-family:sans-serif;color:#1f2937;max-width:600px;margin:auto;padding:20px">
  <h2 style="color:#1e3a5f">📊 Rapport journalier — ${b.nom || 'Caisse-Expert'}</h2>
  <p style="color:#6b7280">Date : <strong>${date}</strong></p>
  <hr style="border-color:#e5e7eb">

  <table style="width:100%;border-collapse:collapse;margin-top:16px">
    <tr style="background:#f3f4f6">
      <td style="padding:8px;border:1px solid #e5e7eb"><strong>Tickets payés</strong></td>
      <td style="padding:8px;border:1px solid #e5e7eb;text-align:right">${t.nb_tickets}</td>
    </tr>
    <tr>
      <td style="padding:8px;border:1px solid #e5e7eb">CA HT</td>
      <td style="padding:8px;border:1px solid #e5e7eb;text-align:right">${(t.ca_ht || 0).toFixed(2)} MAD</td>
    </tr>
    <tr>
      <td style="padding:8px;border:1px solid #e5e7eb">TVA</td>
      <td style="padding:8px;border:1px solid #e5e7eb;text-align:right">${(t.ca_tva || 0).toFixed(2)} MAD</td>
    </tr>
    <tr style="background:#dcfce7">
      <td style="padding:8px;border:1px solid #e5e7eb"><strong>CA TTC</strong></td>
      <td style="padding:8px;border:1px solid #e5e7eb;text-align:right"><strong>${(t.ca_ttc || 0).toFixed(2)} MAD</strong></td>
    </tr>
    <tr>
      <td style="padding:8px;border:1px solid #e5e7eb">Ticket moyen</td>
      <td style="padding:8px;border:1px solid #e5e7eb;text-align:right">${(t.ticket_moyen || 0).toFixed(2)} MAD</td>
    </tr>
    ${t.nb_annulations > 0 ? `
    <tr style="background:#fef2f2">
      <td style="padding:8px;border:1px solid #e5e7eb">Annulations</td>
      <td style="padding:8px;border:1px solid #e5e7eb;text-align:right">${t.nb_annulations}</td>
    </tr>` : ''}
  </table>

  ${v.length ? `
  <h3 style="margin-top:24px">Ventilation par mode de paiement</h3>
  <table style="width:100%;border-collapse:collapse">
    <thead><tr style="background:#f3f4f6">
      <th style="padding:4px 8px;border:1px solid #e5e7eb;text-align:left">Mode</th>
      <th style="padding:4px 8px;border:1px solid #e5e7eb;text-align:right">Total</th>
      <th style="padding:4px 8px;border:1px solid #e5e7eb;text-align:center">Nb</th>
    </tr></thead>
    <tbody>${ventilationHtml}</tbody>
  </table>` : ''}

  ${tp.length ? `
  <h3 style="margin-top:24px">Top 5 produits</h3>
  <table style="width:100%;border-collapse:collapse">
    <thead><tr style="background:#f3f4f6">
      <th style="padding:4px 8px;border:1px solid #e5e7eb;text-align:left">Produit</th>
      <th style="padding:4px 8px;border:1px solid #e5e7eb;text-align:center">Qté</th>
      <th style="padding:4px 8px;border:1px solid #e5e7eb;text-align:right">CA</th>
    </tr></thead>
    <tbody>${topHtml}</tbody>
  </table>` : ''}

  <p style="margin-top:32px;color:#9ca3af;font-size:12px">
    Envoyé automatiquement par Caisse-Expert — ${b.nom || ''} ${b.ville ? '— ' + b.ville : ''}
  </p>
</body></html>`;
}

// ── GET /api/email/config ────────────────────────────────────────────────────
router.get('/config', (req, res) => {
  const config = db.prepare('SELECT * FROM email_config WHERE id = 1').get();
  if (!config) {
    return res.json({ config: null });
  }
  // Ne pas exposer le mot de passe en clair dans la réponse
  const { smtp_pass, ...safe } = config;
  res.json({ config: { ...safe, smtp_pass_defini: !!smtp_pass } });
});

// ── PUT /api/email/config ────────────────────────────────────────────────────
router.put('/config', (req, res) => {
  const { smtp_host, smtp_port, smtp_user, smtp_pass, from_email, from_nom, actif } = req.body;

  const existant = db.prepare('SELECT id FROM email_config WHERE id = 1').get();

  if (existant) {
    // UPSERT : on ne remplace le mot de passe que s'il est fourni
    const champsMaj = {
      smtp_host:  smtp_host  || null,
      smtp_port:  parseInt(smtp_port, 10) || 587,
      smtp_user:  smtp_user  || null,
      from_email: from_email || null,
      from_nom:   from_nom   || null,
      actif:      actif ? 1  : 0,
    };
    if (smtp_pass?.trim()) {
      champsMaj.smtp_pass = smtp_pass.trim();
    }

    const cols = Object.keys(champsMaj).map(k => `${k} = ?`).join(', ');
    db.prepare(`UPDATE email_config SET ${cols} WHERE id = 1`).run(...Object.values(champsMaj));
  } else {
    db.prepare(`
      INSERT INTO email_config (id, smtp_host, smtp_port, smtp_user, smtp_pass, from_email, from_nom, actif)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?)
    `).run(smtp_host || null, parseInt(smtp_port, 10) || 587,
           smtp_user || null, smtp_pass || null,
           from_email || null, from_nom || null, actif ? 1 : 0);
  }

  res.json({ ok: true });
});

// ── POST /api/email/test ─────────────────────────────────────────────────────
router.post('/test', async (req, res) => {
  const config = db.prepare('SELECT * FROM email_config WHERE id = 1').get();
  if (!config?.smtp_host) {
    return res.status(400).json({ error: 'Configuration SMTP non définie' });
  }

  const destinataire = req.body?.email || config.from_email;
  if (!destinataire) {
    return res.status(400).json({ error: 'Adresse email de test manquante' });
  }

  try {
    const transport = creerTransporteur(config);
    await transport.sendMail({
      from:    `"${config.from_nom || 'Caisse-Expert'}" <${config.from_email}>`,
      to:      destinataire,
      subject: '✅ Test SMTP — Caisse-Expert',
      html:    `<h2>Test réussi !</h2><p>La configuration SMTP de Caisse-Expert fonctionne correctement.</p>
                <p>Serveur : ${config.smtp_host}:${config.smtp_port}</p>`,
    });
    res.json({ ok: true, message: `Email de test envoyé à ${destinataire}` });
  } catch (err) {
    res.status(500).json({ error: `Échec SMTP : ${err.message}` });
  }
});

// ── POST /api/email/rapport ──────────────────────────────────────────────────
// Envoyer le rapport journalier (ou d'un shift) par email
router.post('/rapport', async (req, res) => {
  const config = db.prepare('SELECT * FROM email_config WHERE id = 1').get();
  if (!config?.smtp_host || !config.actif) {
    return res.status(400).json({ error: 'Configuration SMTP non définie ou désactivée' });
  }

  const date        = req.body?.date || new Date().toISOString().slice(0, 10);
  const destinataires = req.body?.emails; // tableau ou string

  // Destinataires : soit fournis dans la requête, soit pris dans email_recipients
  let tos;
  if (destinataires) {
    tos = Array.isArray(destinataires) ? destinataires : [destinataires];
  } else {
    const recs = db.prepare('SELECT email FROM email_recipients WHERE actif = 1').all();
    tos = recs.map(r => r.email);
  }

  if (!tos.length) {
    return res.status(400).json({ error: 'Aucun destinataire configuré' });
  }

  // Charger le rapport (on réutilise la logique de rapports.js en important la DB directement)
  const totaux = db.prepare(`
    SELECT COUNT(*) AS nb, COALESCE(SUM(total_ttc), 0) AS ca_ttc
    FROM orders WHERE statut = 'payee' AND date(paye_le) = ?
  `).get(date);

  const ventilation = db.prepare(`
    SELECT p.mode, COALESCE(SUM(p.montant), 0) AS total, COUNT(*) AS nb
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    GROUP BY p.mode ORDER BY total DESC
  `).all(date);

  const topProduits = db.prepare(`
    SELECT COALESCE(oi.nom, pr.nom, 'Article') AS nom,
           SUM(oi.quantite) AS quantite_vendue,
           SUM(oi.quantite * oi.prix_unitaire) AS ca_ttc
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products pr ON pr.id = oi.product_id
    WHERE o.statut = 'payee' AND date(o.paye_le) = ?
    GROUP BY COALESCE(oi.nom, pr.nom) ORDER BY quantite_vendue DESC LIMIT 5
  `).all(date);

  const tva = db.prepare(`
    SELECT COALESCE(SUM(total_ht),0) AS ca_ht, COALESCE(SUM(total_tva),0) AS ca_tva,
           COALESCE(AVG(total_ttc),0) AS ticket_moyen, COUNT(*) AS nb_annulations
    FROM orders WHERE statut IN ('payee','annulee') AND date(paye_le) = ?
  `).get(date);

  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();

  const rapport = {
    business,
    totaux: {
      nb_tickets: totaux.nb,
      ca_ttc: Math.round(totaux.ca_ttc * 100) / 100,
      ca_ht: Math.round((tva?.ca_ht || 0) * 100) / 100,
      ca_tva: Math.round((tva?.ca_tva || 0) * 100) / 100,
      ticket_moyen: Math.round((tva?.ticket_moyen || 0) * 100) / 100,
      nb_annulations: tva?.nb_annulations || 0,
    },
    ventilation,
    top_produits: topProduits,
  };

  try {
    const transport = creerTransporteur(config);
    await transport.sendMail({
      from:    `"${config.from_nom || business?.nom || 'Caisse-Expert'}" <${config.from_email}>`,
      to:      tos.join(', '),
      subject: `📊 Rapport du ${date} — ${business?.nom || 'Caisse-Expert'}`,
      html:    genererHtmlRapport(rapport, date),
    });

    res.json({ ok: true, message: `Rapport envoyé à ${tos.join(', ')}` });
  } catch (err) {
    res.status(500).json({ error: `Échec SMTP : ${err.message}` });
  }
});

module.exports = router;
