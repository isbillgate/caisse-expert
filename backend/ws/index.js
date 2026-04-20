/**
 * ============================================================================
 *  backend/ws/index.js — Serveur WebSocket partagé (KDS + notifications)
 * ============================================================================
 *
 *  Ce module gère le serveur WebSocket qui permet la communication temps réel
 *  entre le serveur et les écrans connectés (cuisine KDS, caisse, serveurs).
 *
 *  Architecture :
 *    - Le WS est attaché au même serveur HTTP qu'Express (même port 3000)
 *    - Les clients s'identifient par rôle dans le message "auth"
 *    - `diffuser(type, data)` envoie un événement à tous les clients connectés
 *    - `diffuserRole(roles, type, data)` cible un groupe de rôles
 *
 *  Événements serveur → clients :
 *    kds:nouvelle_commande   — item ajouté (cuisine doit préparer)
 *    kds:item_pret           — item marqué prêt par la cuisine
 *    kds:commande_payee      — commande finalisée
 *    kds:commande_annulee    — commande annulée
 *    caisse:ping             — heartbeat toutes les 30s
 *
 *  Événements clients → serveur :
 *    auth { token }          — authentification du client WS
 *    ping                    — keepalive du client
 * ============================================================================
 */

const { WebSocketServer } = require('ws');
const { verifyToken } = require('../utils/jwt');

// Instance unique du serveur WS (singleton)
let wss = null;

// Map des clients connectés : ws → { role, userId, prenom }
const clients = new Map();

/**
 * Initialise le serveur WebSocket sur le serveur HTTP fourni.
 * À appeler UNE SEULE FOIS dans server.js après la création du serveur HTTP.
 *
 * @param {import('http').Server} httpServer
 */
function initialiserWS(httpServer) {
  wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (ws, req) => {
    // Nouveau client connecté — non authentifié par défaut
    clients.set(ws, { role: null, userId: null, prenom: 'inconnu' });

    console.log(`[WS] Client connecté (${wss.clients.size} total) depuis ${req.socket.remoteAddress}`);

    // --- Messages reçus du client ---
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch (_) { return; }

      if (msg.type === 'auth') {
        // Le client envoie son JWT pour s'identifier
        try {
          const payload = verifyToken(msg.token);
          clients.set(ws, {
            role:   payload.role,
            userId: payload.id,
            prenom: payload.prenom || payload.username,
          });
          ws.send(JSON.stringify({
            type: 'auth:ok',
            role: payload.role,
            message: `Bienvenue ${payload.prenom || payload.username}`,
          }));
          console.log(`[WS] Authentifié : ${payload.prenom} (${payload.role})`);
        } catch (_) {
          ws.send(JSON.stringify({ type: 'auth:error', message: 'Token invalide' }));
          ws.close();
        }
        return;
      }

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
      }
    });

    // --- Déconnexion ---
    ws.on('close', () => {
      const info = clients.get(ws) || {};
      clients.delete(ws);
      console.log(`[WS] Client déconnecté : ${info.prenom || 'inconnu'} (${wss.clients.size} restants)`);
    });

    ws.on('error', (err) => {
      console.error('[WS] Erreur client :', err.message);
    });
  });

  // Heartbeat toutes les 30 secondes pour détecter les connexions mortes
  setInterval(() => {
    const msg = JSON.stringify({ type: 'caisse:ping', ts: Date.now() });
    for (const [ws] of clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
      } else {
        clients.delete(ws);
      }
    }
  }, 30_000);

  console.log('[WS] Serveur WebSocket initialisé sur le même port HTTP');
}

/**
 * Diffuse un événement à TOUS les clients connectés.
 *
 * @param {string} type   — ex : 'kds:nouvelle_commande'
 * @param {object} data   — payload JSON quelconque
 */
function diffuser(type, data = {}) {
  if (!wss) return; // WS pas encore initialisé
  const msg = JSON.stringify({ type, data, ts: Date.now() });
  for (const [ws, info] of clients) {
    if (ws.readyState === ws.OPEN) {
      try { ws.send(msg); } catch (_) { clients.delete(ws); }
    }
  }
}

/**
 * Diffuse un événement uniquement aux clients ayant l'un des rôles listés.
 *
 * @param {string[]} roles   — ex : ['cuisine', 'gerant']
 * @param {string}   type
 * @param {object}   data
 */
function diffuserRole(roles, type, data = {}) {
  if (!wss) return;
  const msg = JSON.stringify({ type, data, ts: Date.now() });
  for (const [ws, info] of clients) {
    if (ws.readyState === ws.OPEN && roles.includes(info.role)) {
      try { ws.send(msg); } catch (_) { clients.delete(ws); }
    }
  }
}

/**
 * Retourne le nombre de clients connectés (pour monitoring).
 */
function nbClients() {
  return clients.size;
}

module.exports = { initialiserWS, diffuser, diffuserRole, nbClients };
