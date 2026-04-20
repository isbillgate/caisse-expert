/**
 * ============================================================================
 *  routes/auth.js — Authentification (connexion, déconnexion, profil courant)
 * ============================================================================
 *
 *  Routes exposées :
 *    - POST /api/auth/login   Public. Connexion par mot de passe OU par PIN.
 *    - GET  /api/auth/me      Protégé. Retourne le profil du user connecté.
 *    - POST /api/auth/logout  Protégé. Journalise la déconnexion (JWT stateless,
 *                             le vrai logout = suppression du token côté client).
 *
 *  Sécurité :
 *    - La route /login est protégée par un rate-limit (défini dans server.js)
 *      pour limiter les attaques par force brute.
 *    - En cas d'échec, on renvoie toujours le même message peu précis pour
 *      ne pas dire à un attaquant si le username existe ou pas.
 * ============================================================================
 */

const express = require('express');
const { db, journaliser } = require('../database');
const { verifyPassword, verifyPin } = require('../utils/password');
const { signToken } = require('../utils/jwt');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

const MESSAGE_ECHEC = 'Identifiants invalides';

// ----------------------------------------------------------------------------
// POST /api/auth/login
// Corps attendu :
//   { mode: 'password', username, password }
//   { mode: 'pin', pin }
// ----------------------------------------------------------------------------
router.post('/login', async (req, res) => {
  const { mode, username, password, pin } = req.body || {};

  // --- Connexion par mot de passe ------------------------------------------
  if (mode === 'password') {
    if (!username || !password) {
      return res.status(400).json({ error: 'Username et mot de passe requis' });
    }

    const user = db.prepare(`
      SELECT id, username, prenom, nom, password_hash, role, actif
      FROM users
      WHERE username = ?
    `).get(username.trim());

    if (!user || !user.actif) {
      journaliser('login_failed', { details: `username=${username}`, ip: req.ip });
      return res.status(401).json({ error: MESSAGE_ECHEC });
    }

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      journaliser('login_failed', { userId: user.id, details: 'password', ip: req.ip });
      return res.status(401).json({ error: MESSAGE_ECHEC });
    }

    return succesConnexion(req, res, user);
  }

  // --- Connexion par PIN ---------------------------------------------------
  if (mode === 'pin') {
    if (!pin || !/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ error: 'PIN invalide (4 à 6 chiffres)' });
    }

    // On récupère tous les utilisateurs actifs qui ont un PIN défini,
    // puis on teste bcrypt.compare sur chacun jusqu'à trouver un match.
    // Acceptable tant qu'il y a peu d'utilisateurs.
    const candidats = db.prepare(`
      SELECT id, username, prenom, nom, pin_hash, role, actif
      FROM users
      WHERE pin_hash IS NOT NULL AND actif = 1
    `).all();

    let utilisateurTrouve = null;
    for (const u of candidats) {
      // eslint-disable-next-line no-await-in-loop
      if (await verifyPin(pin, u.pin_hash)) {
        utilisateurTrouve = u;
        break;
      }
    }

    if (!utilisateurTrouve) {
      journaliser('login_failed', { details: 'pin', ip: req.ip });
      return res.status(401).json({ error: MESSAGE_ECHEC });
    }

    return succesConnexion(req, res, utilisateurTrouve);
  }

  return res.status(400).json({ error: 'Mode de connexion invalide' });
});

/**
 * Factorisation : génération du token + mise à jour de derniere_connexion
 * + journalisation + réponse HTTP identique pour les deux modes.
 */
function succesConnexion(req, res, user) {
  try {
    // Mise à jour de la dernière connexion
    db.prepare(`UPDATE users SET derniere_connexion = datetime('now') WHERE id = ?`)
      .run(user.id);

    // Signature du token (payload minimal, PAS de hash dedans)
    const token = signToken(user);

    journaliser('login', { userId: user.id, ip: req.ip });

    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        prenom: user.prenom,
        nom: user.nom,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('[auth] Erreur lors du succès connexion :', err);
    return res.status(500).json({ error: 'Erreur interne' });
  }
}

// ----------------------------------------------------------------------------
// GET /api/auth/me — retourne le profil de l'utilisateur connecté
// ----------------------------------------------------------------------------
router.get('/me', authMiddleware, (req, res) => {
  // Le middleware a posé req.user. On le retourne tel quel (sans secret).
  res.json({ user: req.user });
});

// ----------------------------------------------------------------------------
// POST /api/auth/logout — journalisation (logout réel = côté client)
// ----------------------------------------------------------------------------
router.post('/logout', authMiddleware, (req, res) => {
  journaliser('logout', { userId: req.user.id, ip: req.ip });
  // 204 = No Content, code HTTP standard pour un succès sans corps.
  res.status(204).end();
});

module.exports = router;
