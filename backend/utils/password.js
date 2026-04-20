/**
 * ============================================================================
 *  password.js — Hachage et vérification des mots de passe et PIN
 * ============================================================================
 *
 *  On utilise `bcrypt` (et pas une simple fonction de hachage comme SHA-256)
 *  parce que bcrypt est conçu pour être LENT (paramètre "rounds"). Cette
 *  lenteur rend les attaques par force brute très coûteuses pour un attaquant
 *  qui aurait volé la base de données.
 *
 *  Le nombre de "rounds" (coût) est pris depuis .env (BCRYPT_ROUNDS=12).
 *    - 10 ≈ 100 ms par hachage  (rapide, moins sûr)
 *    - 12 ≈ 250 ms par hachage  (recommandé)
 *    - 14 ≈ 1 s par hachage     (très sûr, mais pénible à la connexion)
 *
 *  Note sur le PIN : bcrypt ne différencie pas un mot de passe d'un PIN, on
 *  utilise le même mécanisme. L'attention à avoir est que la vérification
 *  d'un PIN se fait en boucle sur tous les utilisateurs qui en ont un, donc
 *  si votre commerce a > 50 utilisateurs actifs, prévoir une évolution
 *  (non critique en Phase 1).
 * ============================================================================
 */

const bcrypt = require('bcrypt');

function obtenirRounds() {
  const n = parseInt(process.env.BCRYPT_ROUNDS, 10);
  // Garde-fou : si la variable est absente ou invalide, on prend 12 par défaut.
  return Number.isFinite(n) && n >= 4 && n <= 15 ? n : 12;
}

/**
 * Hache un mot de passe en clair. Utilisé lors de la création d'utilisateur.
 */
async function hashPassword(password) {
  return bcrypt.hash(password, obtenirRounds());
}

/**
 * Vérifie qu'un mot de passe en clair correspond au hash stocké.
 * Retourne true ou false.
 */
async function verifyPassword(password, hash) {
  if (!password || !hash) return false;
  return bcrypt.compare(password, hash);
}

/**
 * Hache un PIN numérique (4 à 6 chiffres). Identique à un password côté algo.
 * On le sépare dans une fonction dédiée pour la lisibilité du code appelant.
 */
async function hashPin(pin) {
  return bcrypt.hash(pin, obtenirRounds());
}

/**
 * Vérifie un PIN contre un hash stocké.
 */
async function verifyPin(pin, hash) {
  if (!pin || !hash) return false;
  return bcrypt.compare(pin, hash);
}

module.exports = {
  hashPassword,
  verifyPassword,
  hashPin,
  verifyPin,
};
