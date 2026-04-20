/**
 * ============================================================================
 *  routes/users.js — CRUD des utilisateurs (admin uniquement)
 * ============================================================================
 *
 *  Endpoints :
 *    GET    /api/users        Liste (sans hash)
 *    POST   /api/users        Créer avec bcrypt
 *    PUT    /api/users/:id    Modifier (re-hachage si password/pin fournis)
 *    DELETE /api/users/:id    Désactiver soft-delete (interdit sur soi-même)
 *
 *  Pattern bcrypt : le hachage est ASYNC, donc tout se fait AVANT la
 *  transaction better-sqlite3 qui est synchrone.
 * ============================================================================
 */

const express = require('express');
const { db, journaliser } = require('../database');
const authMiddleware = require('../middleware/auth');
const requireRole   = require('../middleware/role');
const { hashPassword, hashPin } = require('../utils/password');

const router = express.Router();
router.use(authMiddleware);
router.use(requireRole('admin'));

const ROLES_VALIDES = ['admin', 'gerant', 'caissier', 'serveur', 'cuisine'];

// ---------------------------------------------------------------------------
// GET /api/users
// ---------------------------------------------------------------------------
router.get('/', (req, res) => {
  const users = db.prepare(`
    SELECT id, username, prenom, nom, role, actif, derniere_connexion, cree_le
    FROM users ORDER BY nom ASC, prenom ASC
  `).all();
  res.json({ users });
});

// ---------------------------------------------------------------------------
// POST /api/users
// ---------------------------------------------------------------------------
router.post('/', async (req, res) => {
  const { username, prenom, nom, password, pin, role } = req.body || {};

  if (!username || username.trim().length < 3) {
    return res.status(400).json({ error: "Nom d'utilisateur trop court (min 3 caractères)" });
  }
  if (!/^[a-zA-Z0-9_.\-]+$/.test(username)) {
    return res.status(400).json({ error: "Nom d'utilisateur invalide (lettres, chiffres, . _ - uniquement)" });
  }
  if (!prenom || !nom) {
    return res.status(400).json({ error: 'Prénom et nom obligatoires' });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Mot de passe trop court (min 8 caractères)' });
  }
  if (pin && !/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: 'PIN invalide (4 à 6 chiffres)' });
  }
  if (!role || !ROLES_VALIDES.includes(role)) {
    return res.status(400).json({ error: `Rôle invalide. Valeurs : ${ROLES_VALIDES.join(', ')}` });
  }

  // Vérification unicité username
  const existant = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
  if (existant) {
    return res.status(409).json({ error: `Le nom d'utilisateur "${username}" est déjà pris` });
  }

  // Hachages AVANT la transaction (bcrypt est async)
  let passwordHash, pinHash = null;
  try {
    passwordHash = await hashPassword(password);
    if (pin) pinHash = await hashPin(pin);
  } catch (err) {
    return res.status(500).json({ error: 'Erreur interne lors du hachage' });
  }

  const result = db.prepare(`
    INSERT INTO users (username, prenom, nom, password_hash, pin_hash, role)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(username.trim(), prenom.trim(), nom.trim(), passwordHash, pinHash, role);

  journaliser('utilisateur_cree', { userId: req.user.id, details: username });
  const user = db.prepare(
    'SELECT id, username, prenom, nom, role, actif, cree_le FROM users WHERE id = ?'
  ).get(result.lastInsertRowid);
  res.status(201).json(user);
});

// ---------------------------------------------------------------------------
// PUT /api/users/:id
// ---------------------------------------------------------------------------
router.put('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });

  const { prenom, nom, password, pin, role, actif } = req.body || {};

  if (role !== undefined && !ROLES_VALIDES.includes(role)) {
    return res.status(400).json({ error: `Rôle invalide. Valeurs : ${ROLES_VALIDES.join(', ')}` });
  }
  if (password !== undefined && password !== '' && password.length < 8) {
    return res.status(400).json({ error: 'Mot de passe trop court (min 8 caractères)' });
  }
  if (pin !== undefined && pin !== '' && !/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: 'PIN invalide (4 à 6 chiffres, ou vide pour supprimer)' });
  }

  // Hachages si nécessaire (AVANT la transaction)
  let newPasswordHash = undefined; // undefined = ne pas changer
  let newPinHash = undefined;

  if (password && password.trim() !== '') {
    newPasswordHash = await hashPassword(password);
  }
  if (pin !== undefined) {
    // pin = '' → supprimer le PIN (null), pin = '1234' → re-hacher
    newPinHash = pin.trim() !== '' ? await hashPin(pin) : null;
  }

  db.prepare(`
    UPDATE users SET
      prenom        = ?,
      nom           = ?,
      password_hash = ?,
      pin_hash      = ?,
      role          = ?,
      actif         = ?
    WHERE id = ?
  `).run(
    prenom        !== undefined ? prenom.trim()     : user.prenom,
    nom           !== undefined ? nom.trim()        : user.nom,
    newPasswordHash !== undefined ? newPasswordHash : user.password_hash,
    newPinHash      !== undefined ? newPinHash      : user.pin_hash,
    role          !== undefined ? role              : user.role,
    actif         !== undefined ? (actif ? 1 : 0)  : user.actif,
    id
  );

  journaliser('utilisateur_modifie', { userId: req.user.id, details: `id=${id}` });
  const updated = db.prepare(
    'SELECT id, username, prenom, nom, role, actif, derniere_connexion, cree_le FROM users WHERE id = ?'
  ).get(id);
  res.json(updated);
});

// ---------------------------------------------------------------------------
// DELETE /api/users/:id  (soft-delete)
// ---------------------------------------------------------------------------
router.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);

  // Garde : interdit de se désactiver soi-même
  if (id === req.user.id) {
    return res.status(400).json({
      error: 'Vous ne pouvez pas désactiver votre propre compte',
      code: 'self_deactivation',
    });
  }

  const user = db.prepare('SELECT id, actif FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });
  if (!user.actif) return res.status(400).json({ error: 'Utilisateur déjà désactivé' });

  db.prepare('UPDATE users SET actif = 0 WHERE id = ?').run(id);
  journaliser('utilisateur_desactive', { userId: req.user.id, details: `id=${id}` });
  res.json({ success: true });
});

module.exports = router;
