/**
 * ============================================================================
 *  middleware/role.js — Restriction d'accès par rôle
 * ============================================================================
 *
 *  Factory qui retourne un middleware vérifiant que `req.user.role` fait
 *  partie des rôles autorisés. Doit être utilisé APRÈS `middleware/auth.js`
 *  (qui pose `req.user`).
 *
 *  Usage :
 *    const auth = require('./middleware/auth');
 *    const requireRole = require('./middleware/role');
 *    router.post('/users',
 *      auth,
 *      requireRole('admin', 'gerant'),
 *      (req, res) => { ... }
 *    );
 * ============================================================================
 */

function requireRole(...rolesAutorises) {
  return function (req, res, next) {
    if (!req.user) {
      // Sécurité : ne devrait jamais arriver si auth.js est appelé avant,
      // mais on vérifie pour éviter un bug silencieux.
      return res.status(401).json({ error: 'Authentification requise' });
    }
    if (!rolesAutorises.includes(req.user.role)) {
      return res.status(403).json({
        error: "Vous n'avez pas les droits pour cette action",
        code: 'forbidden_role',
      });
    }
    return next();
  };
}

module.exports = requireRole;
