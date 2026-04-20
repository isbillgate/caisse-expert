/**
 * ============================================================================
 *  activities.js — Catalogue des 12 activités supportées par Caisse-Expert
 * ============================================================================
 *
 *  Chaque activité définit :
 *    - `nom`        : libellé affiché dans le wizard (français)
 *    - `icone`      : emoji utilisé sur la carte de sélection
 *    - `categories` : catégories de produits créées par défaut
 *    - `printers`   : imprimantes créées par défaut
 *
 *  Lors du wizard d'installation, l'utilisateur choisit un code (clé de cet
 *  objet), et la route POST /api/setup/install insère automatiquement les
 *  `printers` et `categories` correspondantes. Les catégories sont ensuite
 *  routées vers la bonne imprimante par leur nom (ex : la catégorie "Plats"
 *  est associée à l'imprimante "Cuisine").
 *
 *  L'admin pourra modifier tout cela plus tard depuis l'interface (Phase 2).
 * ============================================================================
 */

/**
 * Petit helper : associe chaque catégorie à une imprimante par son nom
 * (ex : "Cuisine"). Si `printerName` n'existe pas dans la liste, l'association
 * reste nulle (la catégorie imprimera sur la caisse principale par défaut).
 */
function cat(nom, ordre, couleur, printerName = null) {
  return { nom, ordre, couleur, printerName };
}

const ACTIVITIES = {
  restaurant: {
    nom: 'Restaurant',
    icone: '🍽️',
    printers: [
      { nom: 'Caisse',  type: 'usb', largeur_papier: 80 },
      { nom: 'Cuisine', type: 'usb', largeur_papier: 80 },
      { nom: 'Bar',     type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Entrées',         1, '#F59E0B', 'Cuisine'),
      cat('Plats',           2, '#EF4444', 'Cuisine'),
      cat('Desserts',        3, '#EC4899', 'Cuisine'),
      cat('Boissons',        4, '#3B82F6', 'Bar'),
    ],
  },

  cafe_bar: {
    nom: 'Café / Bar',
    icone: '☕',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
      { nom: 'Bar',    type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Boissons chaudes', 1, '#B45309', 'Bar'),
      cat('Boissons froides', 2, '#3B82F6', 'Bar'),
      cat('Alcool',           3, '#7C3AED', 'Bar'),
      cat('Snacks',           4, '#F59E0B', 'Bar'),
    ],
  },

  fast_food: {
    nom: 'Fast-food',
    icone: '🍔',
    printers: [
      { nom: 'Caisse',  type: 'usb', largeur_papier: 80 },
      { nom: 'Cuisine', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Burgers',   1, '#F59E0B', 'Cuisine'),
      cat('Pizzas',    2, '#EF4444', 'Cuisine'),
      cat('Sandwichs', 3, '#10B981', 'Cuisine'),
      cat('Boissons',  4, '#3B82F6', null),
    ],
  },

  boulangerie: {
    nom: 'Boulangerie',
    icone: '🥐',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Pains',         1, '#B45309', null),
      cat('Viennoiseries', 2, '#F59E0B', null),
      cat('Pâtisseries',   3, '#EC4899', null),
      cat('Boissons',      4, '#3B82F6', null),
    ],
  },

  snack: {
    nom: 'Snack',
    icone: '🌮',
    printers: [
      { nom: 'Caisse',  type: 'usb', largeur_papier: 80 },
      { nom: 'Cuisine', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Sandwichs', 1, '#F59E0B', 'Cuisine'),
      cat('Tacos',     2, '#EF4444', 'Cuisine'),
      cat('Boissons',  3, '#3B82F6', null),
      cat('Desserts',  4, '#EC4899', null),
    ],
  },

  epicerie: {
    nom: 'Épicerie',
    icone: '🛒',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Alimentation', 1, '#F59E0B', null),
      cat('Boissons',     2, '#3B82F6', null),
      cat('Hygiène',      3, '#10B981', null),
      cat('Divers',       4, '#6B7280', null),
    ],
  },

  supermarche: {
    nom: 'Supermarché',
    icone: '🏬',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Frais',     1, '#10B981', null),
      cat('Épicerie',  2, '#F59E0B', null),
      cat('Boissons',  3, '#3B82F6', null),
      cat('Hygiène',   4, '#EC4899', null),
      cat('Textile',   5, '#7C3AED', null),
    ],
  },

  boutique: {
    nom: 'Boutique',
    icone: '👕',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Vêtements',   1, '#7C3AED', null),
      cat('Accessoires', 2, '#EC4899', null),
      cat('Chaussures',  3, '#F59E0B', null),
    ],
  },

  librairie: {
    nom: 'Librairie',
    icone: '📚',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Livres',      1, '#B45309', null),
      cat('Fournitures', 2, '#3B82F6', null),
      cat('Presse',      3, '#6B7280', null),
    ],
  },

  salon_coiffure: {
    nom: 'Salon de coiffure',
    icone: '💇',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Coupe',       1, '#EC4899', null),
      cat('Coloration',  2, '#7C3AED', null),
      cat('Soins',       3, '#10B981', null),
      cat('Produits',    4, '#F59E0B', null),
    ],
  },

  pharmacie: {
    nom: 'Pharmacie',
    icone: '💊',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Médicaments',   1, '#EF4444', null),
      cat('Parapharmacie', 2, '#10B981', null),
      cat('Hygiène',       3, '#3B82F6', null),
    ],
  },

  station_lavage: {
    nom: 'Station de lavage',
    icone: '🚗',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Lavage auto', 1, '#3B82F6', null),
      cat('Produits',    2, '#F59E0B', null),
      cat('Services',    3, '#10B981', null),
    ],
  },

  autre: {
    nom: 'Autre',
    icone: '🏪',
    printers: [
      { nom: 'Caisse', type: 'usb', largeur_papier: 80 },
    ],
    categories: [
      cat('Général', 1, '#6B7280', null),
    ],
  },
};

/**
 * Retourne la liste des codes d'activités valides (utile pour validation serveur).
 */
function listerCodes() {
  return Object.keys(ACTIVITIES);
}

/**
 * Retourne une activité par son code, ou null si code inconnu.
 */
function obtenirActivite(code) {
  return ACTIVITIES[code] || null;
}

/**
 * Retourne la liste des activités prête pour affichage (pour le front du wizard).
 */
function listerPourAffichage() {
  return Object.entries(ACTIVITIES).map(([code, a]) => ({
    code,
    nom: a.nom,
    icone: a.icone,
  }));
}

module.exports = {
  ACTIVITIES,
  listerCodes,
  obtenirActivite,
  listerPourAffichage,
};
