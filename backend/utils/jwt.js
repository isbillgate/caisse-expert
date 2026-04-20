/**
 * ============================================================================
 *  jwt.js — Génération et vérification des tokens JWT
 * ============================================================================
 *
 *  Un JWT (JSON Web Token) est une chaîne signée contenant les infos de
 *  l'utilisateur connecté. Il remplace les "sessions" classiques : le serveur
 *  n'a rien à stocker, il vérifie juste la signature à chaque requête.
 *
 *  Avantages : simple, sans dépendance externe (pas de Redis).
 *  Inconvénient : on ne peut pas "invalider" un token émis avant son
 *  expiration (pas de logout côté serveur). Pour la Phase 1 c'est acceptable :
 *  le logout consiste à effacer le token côté client (localStorage).
 *
 *  Règles appliquées :
 *    - JWT_SECRET doit faire >= 32 caractères, sinon le serveur refuse de
 *      démarrer (vérifié dans server.js).
 *    - Durée par défaut : 30 jours (pas de déconnexion auto, demande du
 *      cahier des charges).
 * ============================================================================
 */

const jwt = require('jsonwebtoken');

const EXPIRES_IN = process.env.JWT_EXPIRES_IN || '30d';

function obtenirSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    // Ce cas ne devrait jamais arriver car server.js vérifie au démarrage.
    // Garde-fou pour empêcher l'émission de tokens sur un secret faible.
    throw new Error('JWT_SECRET manquant ou trop court (minimum 32 caractères)');
  }
  return secret;
}

/**
 * Signe un token pour un utilisateur donné.
 * On n'insère QUE les informations nécessaires dans le payload — jamais le
 * hash du password ni le PIN.
 *
 * @param {object} user - ligne users avec au minimum id, username, role, prenom, nom
 * @returns {string} token signé
 */
function signToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    role: user.role,
    prenom: user.prenom,
    nom: user.nom,
  };
  return jwt.sign(payload, obtenirSecret(), { expiresIn: EXPIRES_IN });
}

/**
 * Vérifie un token et retourne son payload. Lève une erreur si invalide
 * ou expiré.
 *
 * @param {string} token
 * @returns {object} payload décodé
 */
function verifyToken(token) {
  return jwt.verify(token, obtenirSecret());
}

module.exports = {
  signToken,
  verifyToken,
};
