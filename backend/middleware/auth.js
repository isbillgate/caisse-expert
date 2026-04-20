/**
 * ============================================================================
 *  middleware/auth.js — Vérification du token JWT sur les routes protégées
 * ============================================================================
 *
 *  Ce middleware :
 *    1. Lit l'en-tête HTTP `Authorization: Bearer <token>`.
 *    2. Vérifie la signature et l'expiration via utils/jwt.js.
 *    3. Injecte le payload dans `req.user` pour les handlers suivants.
 *
 *  Usage typique :
 *    const authMiddleware = require('./middleware/auth');
 *    router.get('/proteged', authMiddleware, (req, res) => { ... });
 *
 *  À combiner avec `middleware/role.js` si on veut restreindre à un rôle.
 * ============================================================================
 */

const { verifyToken } = require('../utils/jwt');

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  // Le format attendu est "Bearer <token>" — on extrait le token.
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({
      error: 'Authentification requise',
      code: 'missing_token',
    });
  }

  try {
    const payload = verifyToken(token);
    req.user = payload;
    return next();
  } catch (err) {
    // Deux cas fréquents : token expiré, ou signature invalide.
    // On renvoie toujours 401 sans détailler la cause (éviter les infos utiles
    // à un attaquant).
    return res.status(401).json({
      error: 'Session invalide ou expirée, veuillez vous reconnecter',
      code: 'invalid_token',
    });
  }
}

module.exports = authMiddleware;
