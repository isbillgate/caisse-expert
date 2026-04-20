/**
 * ============================================================================
 *  routes/setup.js — Wizard d'installation (4 étapes)
 * ============================================================================
 *
 *  Routes exposées :
 *    - GET  /api/setup/status   Public. Dit si l'app est déjà installée.
 *    - GET  /api/setup/activities  Public. Liste les 12 activités + Autre.
 *    - POST /api/setup/install  Public. Effectue l'installation complète.
 *                               Refuse (409) si business existe déjà.
 *
 *  Sécurité : la route /install accepte n'importe qui la première fois,
 *  puisqu'il n'y a pas encore d'admin. C'est un choix standard pour un
 *  logiciel à installer en local. Dès que l'installation est faite, toute
 *  nouvelle tentative renvoie 409.
 *
 *  Toute l'installation se fait dans UNE SEULE TRANSACTION :
 *    - soit tout réussit (business + printers + categories + admin + log)
 *    - soit rien n'est écrit (rollback automatique en cas d'erreur)
 *  C'est LE cas d'usage classique d'une transaction en base de données.
 * ============================================================================
 */

const express = require('express');
const { db, estInstalle, journaliser } = require('../database');
const {
  listerPourAffichage,
  obtenirActivite,
} = require('../config/activities');
const { hashPassword, hashPin } = require('../utils/password');

const router = express.Router();

// ----------------------------------------------------------------------------
// GET /api/setup/status — état de l'installation + infos publiques du commerce
// Retourne aussi le nom du commerce pour l'affichage dans l'accueil et la caisse.
// ----------------------------------------------------------------------------
router.get('/status', (req, res) => {
  const installed = estInstalle();
  if (!installed) {
    return res.json({ installed: false });
  }
  // Lecture des infos publiques (pas de données sensibles)
  const business = db.prepare('SELECT nom, activite, ville FROM business WHERE id = 1').get();
  res.json({ installed: true, business: business || null });
});

// ----------------------------------------------------------------------------
// GET /api/setup/activities — liste des 12 activités (pour le wizard étape 1)
// ----------------------------------------------------------------------------
router.get('/activities', (req, res) => {
  res.json({ activities: listerPourAffichage() });
});

// ----------------------------------------------------------------------------
// POST /api/setup/install — installation complète en une seule requête
// ----------------------------------------------------------------------------
router.post('/install', async (req, res) => {
  // Blocage si déjà installé.
  if (estInstalle()) {
    return res.status(409).json({
      error: "L'application est déjà installée",
      code: 'already_installed',
    });
  }

  const { activite, entreprise, admin } = req.body || {};

  // ----- Validations basiques --------------------------------------------
  // On valide les données côté serveur en plus du frontend : on ne fait
  // JAMAIS confiance au front (un utilisateur malveillant peut appeler
  // directement l'API).
  if (!activite || typeof activite !== 'string') {
    return res.status(400).json({ error: 'Code activité manquant' });
  }
  const activiteConfig = obtenirActivite(activite);
  if (!activiteConfig) {
    return res.status(400).json({ error: `Activité inconnue : ${activite}` });
  }

  if (!entreprise || typeof entreprise !== 'object') {
    return res.status(400).json({ error: 'Informations entreprise manquantes' });
  }
  if (!entreprise.nom || !entreprise.nom.trim()) {
    return res.status(400).json({ error: "Le nom de l'entreprise est obligatoire" });
  }
  const tauxTva = Number(entreprise.taux_tva);
  if (!Number.isFinite(tauxTva) || tauxTva < 0 || tauxTva > 30) {
    return res.status(400).json({ error: 'Taux de TVA invalide (0 à 30)' });
  }

  if (!admin || typeof admin !== 'object') {
    return res.status(400).json({ error: 'Informations administrateur manquantes' });
  }
  if (!admin.username || admin.username.length < 3) {
    return res.status(400).json({ error: "Nom d'utilisateur trop court (min 3 caractères)" });
  }
  if (!admin.password || admin.password.length < 8) {
    return res.status(400).json({ error: 'Mot de passe trop court (min 8 caractères)' });
  }
  if (!admin.prenom || !admin.nom) {
    return res.status(400).json({ error: "Prénom et nom de l'admin obligatoires" });
  }
  if (admin.pin && !/^\d{4,6}$/.test(admin.pin)) {
    return res.status(400).json({ error: 'Le PIN doit contenir 4 à 6 chiffres' });
  }

  // ----- Hachages (bcrypt est asynchrone, on le fait AVANT la transaction
  //       car better-sqlite3 ne supporte pas les transactions async). --------
  let passwordHash, pinHash = null;
  try {
    passwordHash = await hashPassword(admin.password);
    if (admin.pin) {
      pinHash = await hashPin(admin.pin);
    }
  } catch (err) {
    console.error('[setup] Échec hachage :', err);
    return res.status(500).json({ error: 'Erreur interne lors du hachage' });
  }

  // ----- Transaction atomique -------------------------------------------------
  // better-sqlite3 fournit db.transaction(fn) qui enveloppe fn dans BEGIN/COMMIT
  // automatiquement. En cas d'exception, un ROLLBACK est émis.
  const effectuerInstallation = db.transaction(() => {
    // 1) Insertion du business (id=1)
    db.prepare(`
      INSERT INTO business
        (id, nom, activite, adresse, ville, telephone, email,
         ice, if_fiscal, rc, patente, tva, taux_tva)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      entreprise.nom.trim(),
      activite,
      entreprise.adresse || null,
      entreprise.ville || null,
      entreprise.telephone || null,
      entreprise.email || null,
      entreprise.ice || null,
      entreprise.if_fiscal || null,
      entreprise.rc || null,
      entreprise.patente || null,
      entreprise.tva || null,
      tauxTva
    );

    // 2) Insertion des imprimantes par défaut (selon activité choisie)
    //    On mémorise l'id attribué à chaque nom, pour ensuite y lier les catégories.
    const insererPrinter = db.prepare(`
      INSERT INTO printers (nom, type, largeur_papier)
      VALUES (?, ?, ?)
    `);
    const mapPrinterIds = {};
    for (const p of activiteConfig.printers) {
      const result = insererPrinter.run(p.nom, p.type || 'usb', p.largeur_papier || 80);
      mapPrinterIds[p.nom] = result.lastInsertRowid;
    }

    // 3) Insertion des catégories par défaut, en routant chacune vers son imprimante
    const insererCategorie = db.prepare(`
      INSERT INTO categories (nom, ordre, couleur, printer_id)
      VALUES (?, ?, ?, ?)
    `);
    for (const c of activiteConfig.categories) {
      const printerId = c.printerName ? (mapPrinterIds[c.printerName] || null) : null;
      insererCategorie.run(c.nom, c.ordre, c.couleur, printerId);
    }

    // 4) Création de l'utilisateur admin
    const resultAdmin = db.prepare(`
      INSERT INTO users (username, prenom, nom, password_hash, pin_hash, role)
      VALUES (?, ?, ?, ?, ?, 'admin')
    `).run(
      admin.username.trim(),
      admin.prenom.trim(),
      admin.nom.trim(),
      passwordHash,
      pinHash
    );

    // 5) Journalisation
    db.prepare(`
      INSERT INTO activity_logs (user_id, action, details, ip)
      VALUES (?, 'setup_completed', ?, ?)
    `).run(
      resultAdmin.lastInsertRowid,
      JSON.stringify({ activite, entreprise_nom: entreprise.nom }),
      req.ip
    );
  });

  try {
    effectuerInstallation();
  } catch (err) {
    console.error('[setup] Échec installation :', err);
    return res.status(500).json({
      error: "Erreur lors de l'installation",
      details: err.message,
    });
  }

  return res.status(201).json({ success: true });
});

module.exports = router;
