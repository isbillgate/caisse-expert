/**
 * ============================================================================
 *  middleware/bootstrap.js — Garde d'installation
 * ============================================================================
 *
 *  Tant que l'application n'a pas été installée (aucune ligne dans `business`),
 *  toutes les routes API sauf /api/setup/* doivent être bloquées. Sinon un
 *  attaquant pourrait tenter d'appeler /api/auth/login avant même que l'admin
 *  soit créé, ou accéder à des routes en phases futures.
 *
 *  Ce middleware est appliqué sur `/api` UNIQUEMENT dans server.js. Les
 *  ressources statiques (HTML/CSS/JS du wizard) ne passent pas par ici.
 * ============================================================================
 */

const { estInstalle } = require('../database');

function bootstrapGuard(req, res, next) {
  // Les routes de setup DOIVENT rester accessibles avant installation.
  if (req.path.startsWith('/setup')) {
    return next();
  }

  if (!estInstalle()) {
    return res.status(503).json({
      error: "L'application n'est pas encore installée",
      code: 'not_installed',
      // On indique au front où aller : /install
      redirect: '/install',
    });
  }

  return next();
}

module.exports = bootstrapGuard;
