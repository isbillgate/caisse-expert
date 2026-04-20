/**
 * ============================================================================
 *  utils/totaux.js — Calcul des totaux HT / TVA / TTC
 * ============================================================================
 *
 *  Au Maroc, la convention est que le prix affiché est TTC (toutes taxes
 *  comprises). On stocke dans `products.prix` le prix TTC. Les montants
 *  HT et TVA sont dérivés à partir du taux de TVA du commerce.
 *
 *  Formules :
 *    total_ttc = SUM(item.prix_unitaire × item.quantite)
 *    total_ht  = total_ttc / (1 + taux_tva / 100)
 *    total_tva = total_ttc - total_ht
 *
 *  On arrondit à 2 décimales pour éviter les erreurs de virgule flottante
 *  (ex : 0.1 + 0.2 = 0.30000000000000004 en JavaScript).
 *
 *  Cette fonction est appelée :
 *    - dans orders.js après chaque ajout/modif/suppression d'item
 *    - dans la transaction de paiement (vérification finale côté serveur)
 * ============================================================================
 */

/**
 * Arrondit un nombre à 2 décimales.
 */
function arrondir(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Calcule les totaux HT, TVA, TTC d'une liste d'items.
 *
 * @param {Array} items   Tableau d'objets avec `prix_unitaire` et `quantite`
 * @param {number} tauxTva Taux de TVA en pourcent (ex : 20 pour 20%)
 * @returns {{ total_ht: number, total_tva: number, total_ttc: number }}
 */
function calculerTotaux(items, tauxTva) {
  const taux = Number(tauxTva) || 0;

  const total_ttc = arrondir(
    items.reduce((sum, item) => sum + item.prix_unitaire * item.quantite, 0)
  );
  const total_ht  = arrondir(total_ttc / (1 + taux / 100));
  const total_tva = arrondir(total_ttc - total_ht);

  return { total_ht, total_tva, total_ttc };
}

module.exports = { calculerTotaux };
