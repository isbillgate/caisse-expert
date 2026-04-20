/**
 * menu.js — Menu public accessible via QR code de table (Phase 4)
 *
 * Ces routes sont SANS authentification : n'importe quel client scannant
 * le QR code d'une table peut voir le menu et passer commande.
 *
 * Sécurité : le token QR est un UUID opaque aléatoire. Sans connaître
 * l'UUID exact de la table, impossible d'accéder à ce menu.
 * Les commandes créées ici ont source='qr' et user_id=_qr_system.
 */

const express = require('express');
const router  = express.Router();
const { db }  = require('../database');
const { diffuser } = require('../ws/index');

// ── GET /api/menu/:token ─────────────────────────────────────────────────────
// Retourne la table + le catalogue complet (catégories + produits actifs).
// Utilisé par le client mobile pour afficher le menu.
router.get('/:token', (req, res) => {
  const table = db.prepare(`
    SELECT id, numero, zone, capacite, statut
    FROM tables
    WHERE qr_token = ? AND actif = 1
  `).get(req.params.token);

  if (!table) {
    return res.status(404).json({ error: 'QR code invalide ou table désactivée' });
  }

  // Catégories triées par ordre
  const categories = db.prepare(`
    SELECT id, nom, couleur, ordre
    FROM categories
    WHERE actif = 1
    ORDER BY ordre ASC
  `).all();

  // Produits actifs (pas le prix d'achat, uniquement ce que le client voit)
  const products = db.prepare(`
    SELECT p.id, p.category_id, p.nom, p.description, p.prix
    FROM products p
    WHERE p.actif = 1
    ORDER BY p.category_id ASC, p.nom ASC
  `).all();

  res.json({ table, categories, products });
});

// ── POST /api/menu/:token/commander ─────────────────────────────────────────
// Créer une commande depuis le QR client.
// Body : { items: [{product_id, quantite, notes?}], guest_nom, notes? }
router.post('/:token/commander', (req, res) => {
  const table = db.prepare(`
    SELECT * FROM tables WHERE qr_token = ? AND actif = 1
  `).get(req.params.token);

  if (!table) {
    return res.status(404).json({ error: 'QR code invalide ou table désactivée' });
  }

  const { items, guest_nom, notes } = req.body;

  if (!items?.length) {
    return res.status(400).json({ error: 'Votre panier est vide' });
  }
  if (!guest_nom?.trim()) {
    return res.status(400).json({ error: 'Veuillez indiquer votre prénom' });
  }

  // Récupérer l'utilisateur système QR (créé par les migrations)
  const systemUser = db.prepare("SELECT id FROM users WHERE username = '_qr_system'").get();
  if (!systemUser) {
    return res.status(500).json({
      error: 'Configuration QR manquante — contactez l\'administrateur',
    });
  }

  // ── Transaction : créer commande + items + recalculer totaux ──────────────
  const creerCommande = db.transaction(() => {
    // 1. Créer la commande en statut 'ouverte', source 'qr'
    const orderResult = db.prepare(`
      INSERT INTO orders (table_id, user_id, type, statut, notes, source, guest_nom)
      VALUES (?, ?, 'sur_place', 'ouverte', ?, 'qr', ?)
    `).run(table.id, systemUser.id, notes?.trim() || null, guest_nom.trim());

    const orderId = orderResult.lastInsertRowid;

    // 2. Insérer chaque ligne en vérifiant que le produit existe et est actif
    for (const item of items) {
      const product = db.prepare(`
        SELECT id, nom, prix FROM products WHERE id = ? AND actif = 1
      `).get(item.product_id);

      if (!product) {
        throw new Error(`Produit introuvable ou désactivé (id: ${item.product_id})`);
      }

      const quantite = Math.max(1, parseInt(item.quantite, 10) || 1);
      db.prepare(`
        INSERT INTO order_items (order_id, product_id, quantite, prix_unitaire, nom, statut, notes)
        VALUES (?, ?, ?, ?, ?, 'attente', ?)
      `).run(orderId, product.id, quantite, product.prix, product.nom, item.notes?.trim() || null);
    }

    // 3. Recalculer les totaux depuis la DB (source de vérité)
    const lignes = db.prepare(`
      SELECT prix_unitaire, quantite FROM order_items WHERE order_id = ?
    `).all(orderId);

    const total_ttc = lignes.reduce((s, l) => s + l.prix_unitaire * l.quantite, 0);
    const business  = db.prepare('SELECT taux_tva FROM business WHERE id = 1').get();
    const taux      = business?.taux_tva || 20;
    const total_ht  = Math.round((total_ttc / (1 + taux / 100)) * 100) / 100;
    const total_tva = Math.round((total_ttc - total_ht) * 100) / 100;

    db.prepare(`
      UPDATE orders SET total_ht = ?, total_tva = ?, total_ttc = ? WHERE id = ?
    `).run(total_ht, total_tva, total_ttc, orderId);

    // 4. Marquer la table comme occupée
    db.prepare("UPDATE tables SET statut = 'occupee' WHERE id = ?").run(table.id);

    return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  });

  try {
    const order = creerCommande();

    // Diffuser aux serveurs et à la cuisine via WebSocket
    const itemsComplets = db.prepare(`
      SELECT oi.*, c.nom AS categorie_nom
      FROM order_items oi
      LEFT JOIN products p ON p.id = oi.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE oi.order_id = ?
    `).all(order.id);

    diffuser('kds:nouvelle_commande', {
      order: { ...order, numero_table: table.numero },
      items: itemsComplets,
    });

    res.status(201).json({
      order,
      message: `Votre commande a bien été envoyée ! L'équipe s'en occupe.`,
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
