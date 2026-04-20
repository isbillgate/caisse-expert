/**
 * ============================================================================
 *  routes/settings.js — Paramètres système avancés (Phase 7)
 * ============================================================================
 *
 *  GET  /api/settings/business        Infos du commerce (existant via setup)
 *  PUT  /api/settings/business        Modifier les infos commerce (TVA, devise…)
 *  POST /api/settings/logo            Upload du logo (image ≤ 500 Ko)
 *  GET  /api/settings/ticket          Config personnalisation ticket
 *  PUT  /api/settings/ticket          Modifier la config ticket
 *
 *  GET  /api/settings/export/produits       Export catalogue CSV
 *  GET  /api/settings/export/clients        Export clients CSV
 *  GET  /api/settings/export/backup         Télécharger la DB SQLite (admin only)
 *
 *  POST /api/settings/import/produits       Import catalogue CSV (multer)
 * ============================================================================
 */

const express  = require('express');
const path     = require('path');
const fs       = require('fs');
const multer   = require('multer');
const { parse } = require('csv-parse/sync');
const { db }   = require('../database');
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = express.Router();
router.use(requireAuth);

// Dossier uploads : par défaut frontend/img (local), sinon variable d'env UPLOADS_DIR (Railway volume)
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(__dirname, '../../frontend/img');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Configuration multer pour le logo
const stockageMulter = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    // Toujours nommer le fichier "logo" + extension originale
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    cb(null, `logo${ext}`);
  },
});
const uploadLogo = multer({
  storage: stockageMulter,
  limits: { fileSize: 500 * 1024 }, // 500 Ko max
  fileFilter: (req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype);
    cb(ok ? null : new Error('Type de fichier non supporté (jpg, png, webp uniquement)'), ok);
  },
});

// Configuration multer pour l'import CSV (en mémoire, pas sur disque)
const uploadCSV = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 Mo max
  fileFilter: (req, file, cb) => {
    const ok = ['text/csv', 'application/vnd.ms-excel', 'text/plain'].includes(file.mimetype)
      || file.originalname.endsWith('.csv');
    cb(ok ? null : new Error('Fichier CSV uniquement'), ok);
  },
});

// ---------------------------------------------------------------------------
// GET /api/settings/business — infos du commerce
// ---------------------------------------------------------------------------
router.get('/business', (req, res) => {
  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();
  if (!business) return res.status(404).json({ error: 'Commerce non configuré' });
  res.json(business);
});

// ---------------------------------------------------------------------------
// PUT /api/settings/business — modifier les infos commerce
// ---------------------------------------------------------------------------
router.put('/business', requireRole('admin', 'gerant'), (req, res) => {
  const champs = [
    'nom', 'activite', 'adresse', 'ville', 'telephone', 'email',
    'ice', 'if_fiscal', 'rc', 'patente', 'tva',
    'taux_tva', 'devise', 'langue', 'ticket_prefix',
  ];

  const business = db.prepare('SELECT * FROM business WHERE id = 1').get();
  if (!business) return res.status(404).json({ error: 'Commerce non configuré' });

  // Validation taux_tva si fourni
  if (req.body?.taux_tva !== undefined) {
    const t = parseFloat(req.body.taux_tva);
    if (!Number.isFinite(t) || t < 0 || t > 100) {
      return res.status(400).json({ error: 'taux_tva invalide (0–100)' });
    }
  }

  // Construire le SET dynamiquement à partir des champs fournis
  const updates = [];
  const values  = [];
  for (const champ of champs) {
    if (req.body?.[champ] !== undefined) {
      updates.push(`${champ} = ?`);
      values.push(req.body[champ] === '' ? null : req.body[champ]);
    }
  }

  if (!updates.length) {
    return res.status(400).json({ error: 'Aucun champ fourni' });
  }

  values.push(1); // WHERE id = 1
  db.prepare(`UPDATE business SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  const maj = db.prepare('SELECT * FROM business WHERE id = 1').get();
  res.json(maj);
});

// ---------------------------------------------------------------------------
// POST /api/settings/logo — upload du logo
// ---------------------------------------------------------------------------
router.post('/logo', requireRole('admin', 'gerant'), (req, res) => {
  uploadLogo.single('logo')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Aucun fichier reçu' });
    }

    // Sauvegarder le chemin du logo dans business
    const logoPath = `/img/${req.file.filename}`;
    db.prepare("UPDATE business SET logo = ? WHERE id = 1").run(logoPath);

    res.json({ success: true, logo: logoPath });
  });
});

// ---------------------------------------------------------------------------
// GET /api/settings/ticket — configuration personnalisation ticket
// ---------------------------------------------------------------------------
router.get('/ticket', (req, res) => {
  const business = db.prepare(
    'SELECT ticket_prefix, taux_tva, devise, slogan, ticket_bas_de_page, logo FROM business WHERE id = 1'
  ).get();
  res.json(business || {});
});

// ---------------------------------------------------------------------------
// PUT /api/settings/ticket — modifier la config ticket
// ---------------------------------------------------------------------------
router.put('/ticket', requireRole('admin', 'gerant'), (req, res) => {
  const { slogan, ticket_bas_de_page, ticket_prefix } = req.body || {};

  db.prepare(`
    UPDATE business SET
      slogan             = COALESCE(?, slogan),
      ticket_bas_de_page = COALESCE(?, ticket_bas_de_page),
      ticket_prefix      = COALESCE(?, ticket_prefix)
    WHERE id = 1
  `).run(
    slogan              !== undefined ? (slogan || null) : null,
    ticket_bas_de_page  !== undefined ? (ticket_bas_de_page || null) : null,
    ticket_prefix       !== undefined ? (ticket_prefix || null) : null,
  );

  const maj = db.prepare(
    'SELECT ticket_prefix, slogan, ticket_bas_de_page FROM business WHERE id = 1'
  ).get();
  res.json(maj);
});

// ---------------------------------------------------------------------------
// GET /api/settings/export/produits — export catalogue CSV
// ---------------------------------------------------------------------------
router.get('/export/produits', requireRole('admin', 'gerant'), (req, res) => {
  const produits = db.prepare(`
    SELECT p.nom, p.description, p.prix, p.prix_achat, p.stock, p.stock_mini,
           p.unite, p.code_barre, c.nom AS categorie,
           CASE p.actif WHEN 1 THEN 'oui' ELSE 'non' END AS actif
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    ORDER BY c.nom, p.nom
  `).all();

  const entete = 'nom;description;prix;prix_achat;stock;stock_mini;unite;code_barre;categorie;actif\n';
  const lignes = produits.map(p =>
    [
      csvEscape(p.nom),
      csvEscape(p.description || ''),
      String(p.prix || 0).replace('.', ','),
      String(p.prix_achat || '').replace('.', ','),
      String(p.stock || 0).replace('.', ','),
      String(p.stock_mini || 0).replace('.', ','),
      csvEscape(p.unite || 'unite'),
      csvEscape(p.code_barre || ''),
      csvEscape(p.categorie || ''),
      p.actif,
    ].join(';')
  ).join('\n');

  const csv = '\uFEFF' + entete + lignes; // BOM UTF-8 pour Excel Maroc
  const filename = `produits-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

// ---------------------------------------------------------------------------
// GET /api/settings/export/clients — export clients CSV
// ---------------------------------------------------------------------------
router.get('/export/clients', requireRole('admin', 'gerant'), (req, res) => {
  const clients = db.prepare(`
    SELECT c.nom, c.prenom, c.telephone, c.email, c.points, c.cree_le,
           COALESCE(nb.nb_achats, 0) AS nb_achats,
           COALESCE(nb.ca_total, 0) AS ca_total
    FROM clients c
    LEFT JOIN (
      SELECT client_id,
             COUNT(*) AS nb_achats,
             SUM(total_ttc) AS ca_total
      FROM orders WHERE statut = 'payee' AND client_id IS NOT NULL
      GROUP BY client_id
    ) nb ON nb.client_id = c.id
    WHERE c.actif = 1
    ORDER BY c.nom
  `).all();

  const entete = 'nom;prenom;telephone;email;points;nb_achats;ca_total_ttc;inscrit_le\n';
  const lignes = clients.map(c => [
    csvEscape(c.nom),
    csvEscape(c.prenom || ''),
    csvEscape(c.telephone || ''),
    csvEscape(c.email || ''),
    String(c.points || 0).replace('.', ','),
    c.nb_achats,
    String(c.ca_total || 0).replace('.', ','),
    c.cree_le ? c.cree_le.slice(0, 10) : '',
  ].join(';')).join('\n');

  const csv = '\uFEFF' + entete + lignes;
  const filename = `clients-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

// ---------------------------------------------------------------------------
// GET /api/settings/export/backup — télécharger la DB SQLite (admin only)
// ---------------------------------------------------------------------------
router.get('/export/backup', requireRole('admin'), (req, res) => {
  const DB_PATH = path.resolve(__dirname, '../../', process.env.DB_PATH || './backend/db/caisse.db');
  if (!fs.existsSync(DB_PATH)) {
    return res.status(404).json({ error: 'Fichier DB introuvable' });
  }
  const filename = `backup-caisse-${new Date().toISOString().slice(0, 10)}.db`;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.sendFile(DB_PATH);
});

// ---------------------------------------------------------------------------
// POST /api/settings/import/produits — import catalogue CSV
//
// Format CSV attendu (séparateur ; ou ,) :
//   nom;prix;categorie[;description;unite;code_barre;stock;prix_achat]
//   (la ligne d'entête est détectée automatiquement)
//
// Comportement :
//   - Si un produit avec le même nom ET la même catégorie existe → UPDATE
//   - Sinon → INSERT
//   - La catégorie est créée si elle n'existe pas
// ---------------------------------------------------------------------------
router.post('/import/produits', requireRole('admin', 'gerant'), (req, res) => {
  uploadCSV.single('fichier')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier CSV reçu' });

    let lignes;
    try {
      // Décoder UTF-8 (ou ISO-8859-1 si BOM absent)
      let contenu = req.file.buffer.toString('utf-8');
      // Retirer le BOM si présent
      if (contenu.charCodeAt(0) === 0xFEFF) contenu = contenu.slice(1);

      // Détecter le séparateur (point-virgule ou virgule)
      const separateur = contenu.includes(';') ? ';' : ',';

      lignes = parse(contenu, {
        delimiter:  separateur,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true,
      });
    } catch (parseErr) {
      return res.status(400).json({ error: 'Fichier CSV invalide : ' + parseErr.message });
    }

    if (!lignes.length) {
      return res.status(400).json({ error: 'Fichier CSV vide' });
    }

    // Détecter si la première ligne est un entête
    const premiereColonne = (lignes[0][0] || '').toLowerCase();
    const aEntete = premiereColonne === 'nom' || premiereColonne === 'name';
    const debut   = aEntete ? 1 : 0;

    // Résultats de l'import
    let nb_crees = 0, nb_mis_a_jour = 0, nb_erreurs = 0;
    const erreurs = [];

    // Préparer les statements SQL une seule fois
    const trouverCat    = db.prepare("SELECT id FROM categories WHERE nom = ?");
    const creerCat      = db.prepare("INSERT INTO categories (nom, actif) VALUES (?, 1)");
    const trouverProduit = db.prepare(`
      SELECT p.id FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE p.nom = ? AND c.nom = ? AND p.actif = 1
    `);
    const insererProduit = db.prepare(`
      INSERT INTO products (nom, prix, description, category_id, unite, code_barre, stock, prix_achat, actif)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const mettreAJour = db.prepare(`
      UPDATE products SET prix = ?, description = ?, unite = ?, code_barre = ?,
        stock = ?, prix_achat = ? WHERE id = ?
    `);

    const importerTout = db.transaction(() => {
      for (let i = debut; i < lignes.length; i++) {
        const l = lignes[i];
        const numeroLigne = i + 1;

        const nom       = (l[0] || '').trim();
        const prixStr   = (l[1] || '0').replace(',', '.');
        const categorie = (l[2] || 'Divers').trim();
        const desc      = (l[3] || '').trim();
        const unite     = (l[4] || 'unite').trim();
        const codeBarre = (l[5] || '').trim() || null;
        const stockStr  = (l[6] || '0').replace(',', '.');
        const prixAchatStr = (l[7] || '').replace(',', '.');

        if (!nom) {
          nb_erreurs++;
          erreurs.push(`Ligne ${numeroLigne} : nom manquant`);
          continue;
        }

        const prix = parseFloat(prixStr);
        if (!Number.isFinite(prix) || prix < 0) {
          nb_erreurs++;
          erreurs.push(`Ligne ${numeroLigne} (${nom}) : prix invalide "${l[1]}"`);
          continue;
        }

        const stock     = parseFloat(stockStr) || 0;
        const prixAchat = prixAchatStr ? parseFloat(prixAchatStr) || null : null;

        // Trouver ou créer la catégorie
        let cat = trouverCat.get(categorie);
        if (!cat) {
          const r = creerCat.run(categorie);
          cat = { id: r.lastInsertRowid };
        }

        // Chercher si le produit existe déjà (même nom + même catégorie)
        const existant = trouverProduit.get(nom, categorie);
        if (existant) {
          mettreAJour.run(prix, desc || null, unite, codeBarre, stock, prixAchat, existant.id);
          nb_mis_a_jour++;
        } else {
          insererProduit.run(nom, prix, desc || null, cat.id, unite, codeBarre, stock, prixAchat);
          nb_crees++;
        }
      }
    });

    try {
      importerTout();
    } catch (txErr) {
      return res.status(500).json({ error: 'Erreur import : ' + txErr.message });
    }

    res.json({
      success: true,
      nb_crees,
      nb_mis_a_jour,
      nb_erreurs,
      erreurs: erreurs.slice(0, 20), // au max 20 erreurs dans la réponse
    });
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function csvEscape(val) {
  const s = String(val ?? '');
  // Si le champ contient ; " ou \n → l'entourer de guillemets
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

module.exports = router;
