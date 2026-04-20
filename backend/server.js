/**
 * ============================================================================
 *  server.js — Point d'entrée du serveur Caisse-Expert (Phase 3)
 * ============================================================================
 *
 *  Ordre des middlewares (IMPORTANT — ne pas changer sans raison) :
 *    1. helmet         → en-têtes de sécurité + CSP
 *    2. cors           → autorise localhost + plage LAN Wi-Fi
 *    3. express.json   → parsing du body JSON
 *    4. logger custom  → log de chaque requête
 *    5. rate-limit     → limite les tentatives sur /api/auth/login
 *    6. bootstrapGuard → bloque /api si pas installé (sauf /api/setup)
 *    7. routes API
 *    8. static frontend
 *    9. routes pages
 *   10. handler 404 + handler d'erreur final
 *
 *  Phase 3 — Architecture HTTP/WS :
 *    On crée un serveur HTTP natif (http.createServer) et on y attache
 *    à la fois Express (requêtes HTTP) et le serveur WebSocket (ws).
 *    Les deux partagent ainsi le même port 3000.
 * ============================================================================
 */

require('dotenv').config();

const http    = require('http');
const express = require('express');
const path    = require('path');
const cors    = require('cors');
const helmet  = require('helmet');
const rateLimit = require('express-rate-limit');

// --- Vérification de la configuration critique ----------------------------
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('\n' + '='.repeat(70));
  console.error('ERREUR DE CONFIGURATION');
  console.error('JWT_SECRET manquant ou trop court (minimum 32 caractères).');
  console.error('Générez une valeur avec : npm run secret');
  console.error('='.repeat(70) + '\n');
  process.exit(1);
}

// Charge la base de données (crée les tables + applique les migrations)
require('./database');

// Middlewares personnalisés
const loggerMw       = require('./middleware/logger');
const bootstrapGuard = require('./middleware/bootstrap');

// Routes Phase 1
const setupRoutes = require('./routes/setup');
const authRoutes  = require('./routes/auth');

// Routes Phase 2
const categoriesRoutes = require('./routes/categories');
const productsRoutes   = require('./routes/products');
const usersRoutes      = require('./routes/users');
const ordersRoutes     = require('./routes/orders');
const shiftsRoutes     = require('./routes/shifts');
const dashboardRoutes  = require('./routes/dashboard');
const printersRoutes   = require('./routes/printers');

// Routes Phase 3
const ticketsRoutes = require('./routes/tickets');

// Routes Phase 4
const tablesRoutes  = require('./routes/tables');
const menuRoutes    = require('./routes/menu');

// Routes Phase 5
const stocksRoutes   = require('./routes/stocks');
const rapportsRoutes = require('./routes/rapports');
const emailRoutes    = require('./routes/email');

// Routes Phase 6
const clientsRoutes  = require('./routes/clients');
const promosRoutes   = require('./routes/promos');
const facturesRoutes = require('./routes/factures');

// Routes Phase 7
const settingsRoutes   = require('./routes/settings');

const { estInstalle } = require('./database');
const { initialiserWS } = require('./ws/index'); // WebSocket Phase 3

const app  = express();
const PORT = parseInt(process.env.PORT, 10) || 3000;
const FRONTEND_DIR = path.resolve(__dirname, '..', 'frontend');

// ---------------------------------------------------------------------------
// 1) Helmet — en-têtes de sécurité
// ---------------------------------------------------------------------------
// connect-src : on ajoute 'ws:' et 'wss:' pour autoriser les WebSockets
// depuis le navigateur (même origine, même port).
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'", "'unsafe-inline'", 'https://cdn.tailwindcss.com'],
      styleSrc:   ["'self'", "'unsafe-inline'", 'https://cdn.tailwindcss.com', 'https://fonts.googleapis.com'],
      fontSrc:    ["'self'", 'https://fonts.gstatic.com'],
      imgSrc:     ["'self'", 'data:'],
      connectSrc: ["'self'", 'ws:', 'wss:'], // Phase 3 : autoriser WebSocket
    },
  },
}));

// ---------------------------------------------------------------------------
// 2) CORS — autorisation dynamique pour la plage LAN + domaines cloud
// ---------------------------------------------------------------------------
// CORS_ORIGIN (env var) : liste séparée par virgules de domaines autorisés
// Ex. Railway : CORS_ORIGIN=https://caisse-expert-production.up.railway.app
const CORS_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/;
const CORS_EXTRA = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);                          // requête serveur-à-serveur
    if (CORS_REGEX.test(origin)) return cb(null, true);          // LAN local
    if (CORS_EXTRA.includes(origin)) return cb(null, true);      // domaines cloud autorisés
    return cb(new Error('CORS refusé pour origine ' + origin));
  },
  credentials: true,
}));

// ---------------------------------------------------------------------------
// 3) Parsing JSON
// ---------------------------------------------------------------------------
app.use(express.json({ limit: '1mb' }));

// ---------------------------------------------------------------------------
// 4) Logger
// ---------------------------------------------------------------------------
app.use(loggerMw);

// ---------------------------------------------------------------------------
// 5) Rate limit sur /api/auth/login
// ---------------------------------------------------------------------------
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Trop de tentatives de connexion, réessayez dans 15 minutes',
    code: 'rate_limited',
  },
});
app.use('/api/auth/login', loginLimiter);

// ---------------------------------------------------------------------------
// 6) Bootstrap guard
// ---------------------------------------------------------------------------
app.use('/api', bootstrapGuard);

// ---------------------------------------------------------------------------
// 7) Routes API
// ---------------------------------------------------------------------------
app.use('/api/setup',      setupRoutes);
app.use('/api/auth',       authRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/products',   productsRoutes);
app.use('/api/users',      usersRoutes);
app.use('/api/orders',     ordersRoutes);
app.use('/api/shifts',     shiftsRoutes);
app.use('/api/dashboard',  dashboardRoutes);
app.use('/api/printers',   printersRoutes);
app.use('/api/tickets',    ticketsRoutes);  // Phase 3
app.use('/api/tables',    tablesRoutes);   // Phase 4
app.use('/api/menu',      menuRoutes);     // Phase 4 — public, pas de bootstrapGuard nécessaire
app.use('/api/stocks',    stocksRoutes);   // Phase 5
app.use('/api/rapports',  rapportsRoutes); // Phase 5
app.use('/api/email',     emailRoutes);    // Phase 5
app.use('/api/clients',   clientsRoutes);  // Phase 6
app.use('/api/promos',    promosRoutes);   // Phase 6
app.use('/api/factures',  facturesRoutes); // Phase 6
app.use('/api/settings',  settingsRoutes); // Phase 7

// ---------------------------------------------------------------------------
// 8) Fichiers statiques
// ---------------------------------------------------------------------------
app.use(express.static(FRONTEND_DIR));

// Si UPLOADS_DIR pointe en dehors du dossier frontend (ex. volume Railway /data/img),
// on le sert explicitement sous /img pour que les logos s'affichent dans l'UI.
if (process.env.UPLOADS_DIR) {
  const uploadsDir = path.resolve(process.env.UPLOADS_DIR);
  app.use('/img', express.static(uploadsDir));
  console.log(`[uploads] Servi depuis : ${uploadsDir}`);
}

// ---------------------------------------------------------------------------
// 9) Routes pages HTML
// ---------------------------------------------------------------------------
app.get('/', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'accueil', 'index.html'));
});

app.get('/install', (req, res) => {
  if (estInstalle()) return res.redirect('/login');
  res.sendFile(path.join(FRONTEND_DIR, 'install', 'index.html'));
});

app.get('/login', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'login', 'index.html'));
});

app.get('/caisse', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'caisse', 'index.html'));
});

app.get('/admin', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'admin', 'index.html'));
});

// Phase 3 : écran cuisine KDS
app.get('/cuisine', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'cuisine', 'index.html'));
});

// Phase 4 : interface mobile serveur (authentifiée)
app.get('/serveur', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'serveur', 'index.html'));
});

// Phase 4 : menu QR public (sans authentification)
// La route /menu/:token sert la page HTML ; l'API est /api/menu/:token
app.get('/menu/:token', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'menu-client', 'index.html'));
});

// Phase 7 : tableau de bord enrichi
app.get('/dashboard', (req, res) => {
  if (!estInstalle()) return res.redirect('/install');
  res.sendFile(path.join(FRONTEND_DIR, 'dashboard', 'index.html'));
});

// ---------------------------------------------------------------------------
// 10) Handlers 404 + erreur
// ---------------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).json({ error: 'Route inconnue : ' + req.originalUrl });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[erreur]', err);
  res.status(500).json({
    error: 'Erreur interne du serveur',
    details: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// ---------------------------------------------------------------------------
// Démarrage — serveur HTTP natif pour partager le port avec WebSocket
// ---------------------------------------------------------------------------
const httpServer = http.createServer(app);

// Initialiser le serveur WebSocket sur le même serveur HTTP (même port 3000)
initialiserWS(httpServer);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('\n' + '='.repeat(70));
  console.log(`[Caisse-Expert] Serveur démarré sur http://localhost:${PORT}`);
  console.log(`[Caisse-Expert] WebSocket : ws://localhost:${PORT}`);
  console.log(`[Caisse-Expert] Réseau LAN : http://<IP-LOCALE>:${PORT}`);
  console.log(`[Caisse-Expert] KDS cuisine : http://localhost:${PORT}/cuisine`);
  console.log(`[Caisse-Expert] IP locale : ipconfig (ligne Adresse IPv4)`);
  console.log(`[Caisse-Expert] État : ${estInstalle() ? 'installé ✓' : 'pas encore installé → /install'}`);
  console.log('='.repeat(70) + '\n');
});
