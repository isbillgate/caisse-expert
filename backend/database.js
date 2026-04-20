/**
 * ============================================================================
 *  database.js — Accès à la base SQLite de Caisse-Expert
 * ============================================================================
 *
 *  Ce fichier :
 *    1. Ouvre (ou crée) le fichier SQLite `caisse.db` au démarrage.
 *    2. Active les pragmas importants (WAL pour les performances, FK pour
 *       l'intégrité référentielle).
 *    3. Crée toutes les tables de l'application si elles n'existent pas.
 *    4. Expose l'instance `db` et quelques helpers pour les routes.
 *
 *  Pourquoi `better-sqlite3` et non `sqlite3` ?
 *    - API synchrone = plus simple à lire pour un débutant (pas de callbacks/Promises).
 *    - Beaucoup plus rapide pour un usage local mono-processus comme une caisse.
 *    - Supporte nativement les transactions via `db.transaction()`.
 *
 *  Règles fiscales Maroc (IMPORTANT) :
 *    - La colonne `business.ticket_compteur` doit être incrémentée UNIQUEMENT
 *      dans une transaction lors de la finalisation d'une commande (Phase 2).
 *    - Une commande avec `ticket_numero` non NULL ne doit JAMAIS être
 *      supprimée. Pour annuler : passer `orders.statut = 'annulee'`.
 *    - Les mentions ICE / IF / RC / Patente / TVA stockées dans `business`
 *      doivent apparaître sur chaque ticket imprimé (Phase 3).
 * ============================================================================
 */

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// Chemin du fichier DB, pris depuis .env (ex : ./backend/db/caisse.db)
// On résout en chemin absolu à partir de la racine du projet pour éviter les
// problèmes de slashs sur Windows.
const DB_PATH = path.resolve(__dirname, '..', process.env.DB_PATH || './backend/db/caisse.db');

// On s'assure que le dossier parent (backend/db) existe bien avant l'ouverture.
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

// Ouverture de la base. Si le fichier n'existe pas, il est créé automatiquement.
const db = new Database(DB_PATH);

// --- Pragmas importants ------------------------------------------------------
// journal_mode=WAL : meilleures performances en lecture/écriture concurrentes
// (plusieurs tablettes qui prennent des commandes en même temps en Phase 2).
db.pragma('journal_mode = WAL');
// foreign_keys=ON : active la vérification des clés étrangères (OFF par défaut
// dans SQLite, ce qui surprend beaucoup de débutants).
db.pragma('foreign_keys = ON');

/**
 * Crée toutes les tables de l'application si elles n'existent pas encore.
 *
 * On crée TOUTES les tables dès la Phase 1, même celles qui ne seront
 * utilisées qu'en Phase 2/3/4/5. Cela évite de gérer des migrations
 * complexes plus tard : la structure est posée dès le départ.
 */
function initialiserSchema() {
  // --- TABLE business (informations du commerce, une seule ligne id=1) -------
  db.exec(`
    CREATE TABLE IF NOT EXISTS business (
      id              INTEGER PRIMARY KEY CHECK (id = 1),
      nom             TEXT NOT NULL,
      activite        TEXT NOT NULL,
      adresse         TEXT,
      ville           TEXT,
      telephone       TEXT,
      email           TEXT,
      ice             TEXT,
      if_fiscal       TEXT,
      rc              TEXT,
      patente         TEXT,
      tva             TEXT,
      taux_tva        REAL DEFAULT 20,
      devise          TEXT DEFAULT 'MAD',
      langue          TEXT DEFAULT 'fr',
      ticket_compteur INTEGER DEFAULT 0,
      ticket_prefix   TEXT DEFAULT 'T',
      cree_le         TEXT DEFAULT (datetime('now'))
    );
  `);

  // --- TABLE users (comptes utilisateurs internes, PAS les clients QR) -------
  // Le rôle est contraint par un CHECK — impossible d'insérer un rôle invalide.
  // `pin_hash` est optionnel : tous les employés n'ont pas besoin d'un PIN.
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      username            TEXT UNIQUE NOT NULL,
      prenom              TEXT NOT NULL,
      nom                 TEXT NOT NULL,
      password_hash       TEXT NOT NULL,
      pin_hash            TEXT,
      role                TEXT NOT NULL CHECK (role IN ('admin','gerant','caissier','serveur','cuisine')),
      actif               INTEGER DEFAULT 1,
      derniere_connexion  TEXT,
      cree_le             TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_users_role     ON users(role);
  `);

  // --- TABLE activity_logs (piste d'audit : login, setup, …) -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id   INTEGER,
      action    TEXT NOT NULL,
      details   TEXT,
      ip        TEXT,
      cree_le   TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_logs_user   ON activity_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_logs_action ON activity_logs(action);
  `);

  // --- TABLE printers (imprimantes configurées, remplie au wizard) -----------
  db.exec(`
    CREATE TABLE IF NOT EXISTS printers (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      nom             TEXT NOT NULL,
      type            TEXT,
      adresse         TEXT,
      largeur_papier  INTEGER DEFAULT 80,
      actif           INTEGER DEFAULT 1
    );
  `);

  // --- TABLE categories (catégories de produits, remplie au wizard) ----------
  // On DÉCLARE la FK vers printers : une catégorie peut être routée vers une
  // imprimante spécifique (ex : "Plats" imprime en cuisine, "Boissons" au bar).
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      nom         TEXT NOT NULL,
      ordre       INTEGER DEFAULT 0,
      couleur     TEXT,
      printer_id  INTEGER,
      actif       INTEGER DEFAULT 1,
      FOREIGN KEY (printer_id) REFERENCES printers(id)
    );
  `);

  // --- TABLE products (catalogue, rempli en Phase 2) -------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id  INTEGER NOT NULL,
      nom          TEXT NOT NULL,
      description  TEXT,
      prix         REAL NOT NULL,
      prix_achat   REAL,
      stock        REAL DEFAULT 0,
      unite        TEXT DEFAULT 'unite',
      code_barre   TEXT,
      image        TEXT,
      actif        INTEGER DEFAULT 1,
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );
    CREATE INDEX IF NOT EXISTS idx_products_category  ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_codebarre ON products(code_barre);
  `);

  // --- TABLE tables (tables du restaurant, QR code client en Phase 4) --------
  db.exec(`
    CREATE TABLE IF NOT EXISTS tables (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      numero     TEXT NOT NULL UNIQUE,
      capacite   INTEGER DEFAULT 4,
      zone       TEXT,
      qr_code    TEXT,
      statut     TEXT DEFAULT 'libre' CHECK (statut IN ('libre','occupee','reservee'))
    );
  `);

  // --- TABLE orders (commandes / tickets) ------------------------------------
  // `ticket_numero` est UNIQUE mais nullable : tant que la commande n'est pas
  // finalisée, elle n'a pas encore de numéro fiscal. À la validation, on
  // prendra business.ticket_compteur + 1 dans une transaction.
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_numero  INTEGER UNIQUE,
      table_id       INTEGER,
      user_id        INTEGER NOT NULL,
      type           TEXT DEFAULT 'sur_place' CHECK (type IN ('sur_place','emporter','livraison')),
      statut         TEXT DEFAULT 'ouverte' CHECK (statut IN ('ouverte','envoyee','prete','servie','payee','annulee')),
      total_ht       REAL DEFAULT 0,
      total_tva      REAL DEFAULT 0,
      total_ttc      REAL DEFAULT 0,
      notes          TEXT,
      cree_le        TEXT DEFAULT (datetime('now')),
      paye_le        TEXT,
      FOREIGN KEY (table_id) REFERENCES tables(id),
      FOREIGN KEY (user_id)  REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_orders_statut ON orders(statut);
    CREATE INDEX IF NOT EXISTS idx_orders_ticket ON orders(ticket_numero);
  `);

  // --- TABLE order_items (lignes d'une commande) -----------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS order_items (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id       INTEGER NOT NULL,
      product_id     INTEGER NOT NULL,
      quantite       REAL NOT NULL,
      prix_unitaire  REAL NOT NULL,
      notes          TEXT,
      statut         TEXT DEFAULT 'attente',
      FOREIGN KEY (order_id)   REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
    CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
  `);

  // --- TABLE payments (encaissements) ----------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS payments (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id  INTEGER NOT NULL,
      mode      TEXT NOT NULL CHECK (mode IN ('especes','carte','cheque','virement','autre')),
      montant   REAL NOT NULL,
      cree_le   TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id)
    );
  `);

  // --- TABLE stock_movements (journal des mouvements de stock) ---------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL,
      type        TEXT CHECK (type IN ('entree','sortie','ajustement','vente')),
      quantite    REAL NOT NULL,
      motif       TEXT,
      user_id     INTEGER,
      cree_le     TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (user_id)    REFERENCES users(id)
    );
  `);

  // --- TABLE shifts (ouverture / fermeture de caisse, "session" d'un caissier)
  db.exec(`
    CREATE TABLE IF NOT EXISTS shifts (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id        INTEGER NOT NULL,
      ouverture      TEXT DEFAULT (datetime('now')),
      fermeture      TEXT,
      fond_caisse    REAL DEFAULT 0,
      total_especes  REAL DEFAULT 0,
      total_carte    REAL DEFAULT 0,
      ecart          REAL,
      notes          TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  // --- TABLE email_config (configuration SMTP, une seule ligne id=1) ---------
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_config (
      id          INTEGER PRIMARY KEY CHECK (id = 1),
      smtp_host   TEXT,
      smtp_port   INTEGER,
      smtp_user   TEXT,
      smtp_pass   TEXT,
      from_email  TEXT,
      from_nom    TEXT,
      actif       INTEGER DEFAULT 0
    );
  `);

  // --- TABLE clients (base clients / programme de fidélité) — Phase 6 --------
  // `points` : nombre de points cumulés (1 point = 1 MAD par défaut).
  // `telephone` est UNIQUE car c'est le moyen principal de reconnaissance en caisse.
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      nom         TEXT NOT NULL,
      prenom      TEXT,
      telephone   TEXT UNIQUE,
      email       TEXT,
      notes       TEXT,
      points      REAL DEFAULT 0,
      actif       INTEGER DEFAULT 1,
      cree_le     TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_clients_telephone ON clients(telephone);
  `);

  // --- TABLE promos (codes promotionnels) — Phase 6 --------------------------
  // type 'pourcent' : remise en % du total TTC.
  // type 'montant'  : remise en MAD fixe.
  // utilisations_max = 0 signifie illimité.
  // date_debut / date_fin : null = pas de contrainte de date.
  db.exec(`
    CREATE TABLE IF NOT EXISTS promos (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      code              TEXT UNIQUE NOT NULL,
      libelle           TEXT,
      type              TEXT NOT NULL CHECK (type IN ('pourcent','montant')),
      valeur            REAL NOT NULL,
      min_achat         REAL DEFAULT 0,
      utilisations_max  INTEGER DEFAULT 0,
      utilisations      INTEGER DEFAULT 0,
      date_debut        TEXT,
      date_fin          TEXT,
      actif             INTEGER DEFAULT 1,
      cree_le           TEXT DEFAULT (datetime('now'))
    );
  `);

  // --- TABLE email_recipients (destinataires des rapports auto) --------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_recipients (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL,
      type_rapport  TEXT,
      actif         INTEGER DEFAULT 1
    );
  `);
}

// On appelle l'initialisation dès le chargement du module.
initialiserSchema();

// ─────────────────────────────────────────────────────────────────────────────
// MIGRATIONS — ajout de colonnes manquantes sur les installations Phase 1/2
// SQLite n'a pas "ADD COLUMN IF NOT EXISTS", donc on tente l'ALTER et on
// attrape l'erreur silencieusement si la colonne existe déjà.
// ─────────────────────────────────────────────────────────────────────────────
(function appliquerMigrations() {
  const migrations = [
    // Phase 3 — printers : colonnes de configuration réseau / série
    'ALTER TABLE printers ADD COLUMN connexion   TEXT DEFAULT "usb"',
    'ALTER TABLE printers ADD COLUMN adresse_ip  TEXT',
    'ALTER TABLE printers ADD COLUMN port_tcp    INTEGER DEFAULT 9100',
    'ALTER TABLE printers ADD COLUMN port_serie  TEXT',
    // order_items.nom — snapshot du nom produit (utile si le produit est renommé)
    'ALTER TABLE order_items ADD COLUMN nom TEXT',
    // Phase 4 — orders : source de la commande (caisse, serveur, qr) + nom client QR
    'ALTER TABLE orders ADD COLUMN source    TEXT DEFAULT "caisse"',
    'ALTER TABLE orders ADD COLUMN guest_nom TEXT',
    // Phase 4 — tables : token unique pour le QR code + colonne actif (soft-delete)
    'ALTER TABLE tables ADD COLUMN qr_token TEXT',
    'ALTER TABLE tables ADD COLUMN actif    INTEGER DEFAULT 1',
    // Phase 5 — stocks : seuil d'alerte configurable par produit
    'ALTER TABLE products ADD COLUMN stock_mini REAL DEFAULT 0',
    // Phase 5 — shifts : flag "rapport Z envoyé par email"
    'ALTER TABLE shifts ADD COLUMN rapport_envoye INTEGER DEFAULT 0',
    // Phase 7 — business : logo, slogan, pied de ticket
    'ALTER TABLE business ADD COLUMN logo              TEXT',
    'ALTER TABLE business ADD COLUMN slogan            TEXT',
    'ALTER TABLE business ADD COLUMN ticket_bas_de_page TEXT',
    // Phase 6 — orders : rattachement client, remises, code promo, points fidélité
    'ALTER TABLE orders ADD COLUMN client_id       INTEGER',
    'ALTER TABLE orders ADD COLUMN remise_montant  REAL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN remise_pourcent REAL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN remise_motif    TEXT',
    'ALTER TABLE orders ADD COLUMN promo_code      TEXT',
    'ALTER TABLE orders ADD COLUMN points_gagnes   REAL DEFAULT 0',
  ];
  for (const sql of migrations) {
    try { db.exec(sql); } catch (_) { /* colonne déjà présente, ignoré */ }
  }

  // ── Utilisateur système pour les commandes QR client ──────────────────────
  // Cet utilisateur ne peut jamais se connecter (actif=0) mais il est requis
  // comme user_id sur les commandes créées via les QR codes de table.
  // On l'insère une seule fois si absent.
  try {
    const existe = db.prepare("SELECT id FROM users WHERE username = '_qr_system'").get();
    if (!existe) {
      db.prepare(`
        INSERT INTO users (username, prenom, nom, password_hash, role, actif)
        VALUES ('_qr_system', 'Système', 'QR', 'NO_LOGIN_SYSTEM_USER', 'serveur', 0)
      `).run();
      console.log('[migration] Utilisateur système _qr_system créé.');
    }
  } catch (e) {
    console.error('[migration] Erreur création _qr_system :', e.message);
  }
})();

/**
 * Vérifie si l'application a déjà été installée (wizard complété).
 * L'installation est considérée faite dès qu'il existe une ligne dans `business`.
 */
function estInstalle() {
  const row = db.prepare('SELECT COUNT(*) AS n FROM business').get();
  return row.n > 0;
}

/**
 * Insère une entrée dans la table d'audit. Ne lève jamais d'erreur bloquante.
 */
function journaliser(action, { userId = null, details = null, ip = null } = {}) {
  try {
    db.prepare(
      'INSERT INTO activity_logs (user_id, action, details, ip) VALUES (?, ?, ?, ?)'
    ).run(userId, action, details, ip);
  } catch (err) {
    // On se contente d'un console.error : un échec d'audit ne doit jamais
    // casser la fonctionnalité métier.
    console.error('[audit] Échec journalisation :', err.message);
  }
}

module.exports = {
  db,
  estInstalle,
  journaliser,
};
