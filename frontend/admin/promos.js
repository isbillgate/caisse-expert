/**
 * ============================================================================
 *  admin/promos.js — Gestion des codes promotionnels (Phase 6)
 * ============================================================================
 */

// ── Initialisation ────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  chargerPromos();

  document.getElementById('btn-nouveau').addEventListener('click', () => ouvrirModal());
  document.getElementById('form-promo').addEventListener('submit', sauvegarderPromo);
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);

  // Mise à jour de l'unité et de l'aperçu quand le type ou la valeur changent
  document.getElementById('promo-type').addEventListener('change', mettreAJourApercu);
  document.getElementById('promo-valeur').addEventListener('input', mettreAJourApercu);
  document.getElementById('promo-min-achat').addEventListener('input', mettreAJourApercu);
});

// ── Chargement liste ──────────────────────────────────────────────────────────
async function chargerPromos() {
  try {
    const promos = await api('/api/promos');
    afficherPromos(promos);
  } catch (err) {
    afficherErreur(err.message);
  }
}

// ── Rendu tableau ─────────────────────────────────────────────────────────────
const ETAT_BADGES = {
  actif:    'bg-green-100 text-green-800',
  inactif:  'bg-gray-100 text-gray-500',
  expire:   'bg-red-100 text-red-600',
  epuise:   'bg-orange-100 text-orange-700',
  a_venir:  'bg-blue-100 text-blue-700',
};
const ETAT_LABELS = {
  actif:   'Actif',
  inactif: 'Inactif',
  expire:  'Expiré',
  epuise:  'Épuisé',
  a_venir: 'À venir',
};

function afficherPromos(promos) {
  const tbody = document.getElementById('tbody-promos');
  if (!promos.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="px-4 py-8 text-center text-gray-400">Aucun code promo</td></tr>';
    return;
  }

  tbody.innerHTML = promos.map(p => {
    const remise = p.type === 'pourcent'
      ? `${p.valeur}%`
      : `${p.valeur.toFixed(2)} MAD`;

    const utilisations = p.utilisations_max > 0
      ? `${p.utilisations} / ${p.utilisations_max}`
      : `${p.utilisations} / ∞`;

    const validite = [
      p.date_debut ? `à partir du ${formatDate(p.date_debut)}` : null,
      p.date_fin   ? `jusqu'au ${formatDate(p.date_fin)}` : null,
    ].filter(Boolean).join('<br>') || '<span class="text-gray-300">Illimitée</span>';

    const etatClass = ETAT_BADGES[p.etat] || ETAT_BADGES.inactif;
    const etatLabel = ETAT_LABELS[p.etat] || p.etat;

    return `
      <tr class="hover:bg-gray-50">
        <td class="px-4 py-3">
          <span class="font-mono font-bold text-gray-800 bg-gray-100 px-2 py-0.5 rounded">
            ${escHtml(p.code)}
          </span>
        </td>
        <td class="px-4 py-3 text-gray-600">${p.libelle ? escHtml(p.libelle) : '<span class="text-gray-300">—</span>'}</td>
        <td class="px-4 py-3 font-medium text-green-700">${remise}</td>
        <td class="px-4 py-3 text-gray-600">${p.min_achat > 0 ? p.min_achat.toFixed(2) + ' MAD' : '<span class="text-gray-300">—</span>'}</td>
        <td class="px-4 py-3 text-gray-600">${utilisations}</td>
        <td class="px-4 py-3 text-gray-500 text-xs">${validite}</td>
        <td class="px-4 py-3">
          <span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium ${etatClass}">
            ${etatLabel}
          </span>
        </td>
        <td class="px-4 py-3 text-right space-x-2">
          <button onclick="chargerPourEdition(${p.id})" class="text-gray-600 hover:underline text-xs">Modifier</button>
          <button onclick="toggleActif(${p.id}, ${p.actif})"
                  class="${p.actif ? 'text-orange-500' : 'text-green-600'} hover:underline text-xs">
            ${p.actif ? 'Désactiver' : 'Activer'}
          </button>
          <button onclick="supprimerPromo(${p.id}, '${escHtml(p.code)}')" class="text-red-500 hover:underline text-xs">Suppr.</button>
        </td>
      </tr>`;
  }).join('');
}

// ── Modal ─────────────────────────────────────────────────────────────────────
function ouvrirModal(promo = null) {
  const modal = document.getElementById('modal');
  document.getElementById('modal-titre').textContent = promo ? 'Modifier le code promo' : 'Nouveau code promo';
  document.getElementById('modal-erreur').classList.add('hidden');
  document.getElementById('apercu-promo').classList.add('hidden');

  document.getElementById('promo-id').value        = promo?.id || '';
  document.getElementById('promo-code').value      = promo?.code || '';
  document.getElementById('promo-libelle').value   = promo?.libelle || '';
  document.getElementById('promo-type').value      = promo?.type || 'pourcent';
  document.getElementById('promo-valeur').value    = promo?.valeur || '';
  document.getElementById('promo-min-achat').value = promo?.min_achat || 0;
  document.getElementById('promo-util-max').value  = promo?.utilisations_max || 0;
  document.getElementById('promo-debut').value     = promo?.date_debut || '';
  document.getElementById('promo-fin').value       = promo?.date_fin || '';

  // Le code ne peut pas être modifié (risque de doublon)
  document.getElementById('promo-code').readOnly = !!promo;

  mettreAJourApercu();
  modal.classList.remove('hidden');
}

function fermerModal() {
  document.getElementById('modal').classList.add('hidden');
}

function mettreAJourApercu() {
  const type  = document.getElementById('promo-type').value;
  const valeur = parseFloat(document.getElementById('promo-valeur').value);
  const minAchat = parseFloat(document.getElementById('promo-min-achat').value) || 0;
  const unite = document.getElementById('promo-unite');
  const apercu = document.getElementById('apercu-promo');

  unite.textContent = type === 'pourcent' ? '%' : 'MAD';

  if (!Number.isFinite(valeur) || valeur <= 0) {
    apercu.classList.add('hidden');
    return;
  }

  let texte = '';
  if (type === 'pourcent') {
    texte = `Remise de ${valeur}% sur le total`;
  } else {
    texte = `Remise de ${valeur.toFixed(2)} MAD sur le total`;
  }
  if (minAchat > 0) texte += ` (achat minimum : ${minAchat.toFixed(2)} MAD)`;

  apercu.textContent = '✅ Aperçu : ' + texte;
  apercu.classList.remove('hidden');
}

async function chargerPourEdition(id) {
  try {
    // La liste retourne les promos, on trouve celle avec cet id
    const promos = await api('/api/promos');
    const promo = promos.find(p => p.id === id);
    if (promo) ouvrirModal(promo);
  } catch (err) {
    afficherErreur(err.message);
  }
}

async function sauvegarderPromo(e) {
  e.preventDefault();
  const errEl = document.getElementById('modal-erreur');
  errEl.classList.add('hidden');

  const id = document.getElementById('promo-id').value;
  const body = {
    code:             document.getElementById('promo-code').value.trim().toUpperCase(),
    libelle:          document.getElementById('promo-libelle').value.trim() || null,
    type:             document.getElementById('promo-type').value,
    valeur:           parseFloat(document.getElementById('promo-valeur').value),
    min_achat:        parseFloat(document.getElementById('promo-min-achat').value) || 0,
    utilisations_max: parseInt(document.getElementById('promo-util-max').value, 10) || 0,
    date_debut:       document.getElementById('promo-debut').value || null,
    date_fin:         document.getElementById('promo-fin').value || null,
  };

  try {
    if (id) {
      await api(`/api/promos/${id}`, 'PUT', body);
    } else {
      await api('/api/promos', 'POST', body);
    }
    fermerModal();
    chargerPromos();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

async function toggleActif(id, etatActuel) {
  try {
    await api(`/api/promos/${id}`, 'PUT', { actif: etatActuel ? 0 : 1 });
    chargerPromos();
  } catch (err) {
    afficherErreur(err.message);
  }
}

async function supprimerPromo(id, code) {
  if (!confirm(`Désactiver et supprimer le code "${code}" ?`)) return;
  try {
    await api(`/api/promos/${id}`, 'DELETE');
    chargerPromos();
  } catch (err) {
    afficherErreur(err.message);
  }
}

// ── Utilitaires ───────────────────────────────────────────────────────────────
function afficherErreur(msg) {
  const el = document.getElementById('erreur');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

function formatDate(str) {
  if (!str) return '';
  // str est YYYY-MM-DD, on affiche DD/MM/YYYY
  const [y, m, d] = str.split('-');
  return `${d}/${m}/${y}`;
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
