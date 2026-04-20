/**
 * ============================================================================
 *  admin/clients.js — Gestion de la base clients + fidélité (Phase 6)
 * ============================================================================
 */

// ── État ──────────────────────────────────────────────────────────────────────
let pageCourante  = 1;
let totalPages    = 1;
let rechercheEnCours = '';
let timerRecherche = null;
let clientFicheId = null;  // ID du client ouvert dans la fiche détail

// ── Initialisation ────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  chargerClients();

  // Recherche avec délai (éviter une requête à chaque touche)
  document.getElementById('input-recherche').addEventListener('input', e => {
    clearTimeout(timerRecherche);
    timerRecherche = setTimeout(() => {
      rechercheEnCours = e.target.value.trim();
      pageCourante = 1;
      chargerClients();
    }, 350);
  });

  // Pagination
  document.getElementById('btn-prev').addEventListener('click', () => {
    if (pageCourante > 1) { pageCourante--; chargerClients(); }
  });
  document.getElementById('btn-next').addEventListener('click', () => {
    if (pageCourante < totalPages) { pageCourante++; chargerClients(); }
  });

  // Bouton nouveau client
  document.getElementById('btn-nouveau').addEventListener('click', () => ouvrirModal());

  // Formulaire
  document.getElementById('form-client').addEventListener('submit', sauvegarderClient);
  document.getElementById('btn-annuler').addEventListener('click', fermerModal);

  // Fiche client
  document.getElementById('btn-fermer-fiche').addEventListener('click', fermerFiche);
  document.getElementById('btn-ajuster-points').addEventListener('click', ajusterPoints);
  document.getElementById('btn-modifier-depuis-fiche').addEventListener('click', () => {
    fermerFiche();
    // Charger le client dans le modal d'édition
    chargerPourEdition(clientFicheId);
  });
});

// ── Chargement liste ──────────────────────────────────────────────────────────
async function chargerClients() {
  try {
    let url = `/api/clients?page=${pageCourante}&limite=25`;
    if (rechercheEnCours) url += `&q=${encodeURIComponent(rechercheEnCours)}`;

    const data = await api(url);
    afficherClients(data.clients);

    totalPages = data.pages || 1;
    document.getElementById('pagination').classList.toggle('hidden', data.total <= 25);
    document.getElementById('info-pagination').textContent =
      `${data.total} client${data.total > 1 ? 's' : ''} — page ${data.page} / ${totalPages}`;
    document.getElementById('btn-prev').disabled = pageCourante <= 1;
    document.getElementById('btn-next').disabled = pageCourante >= totalPages;
  } catch (err) {
    afficherErreur(err.message);
  }
}

// ── Rendu tableau ─────────────────────────────────────────────────────────────
function afficherClients(clients) {
  const tbody = document.getElementById('tbody-clients');
  if (!clients.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-gray-400">Aucun client trouvé</td></tr>';
    return;
  }

  tbody.innerHTML = clients.map(c => `
    <tr class="hover:bg-gray-50 cursor-pointer" data-id="${c.id}">
      <td class="px-4 py-3 font-medium text-gray-800">
        ${escHtml(c.prenom ? c.prenom + ' ' : '')}${escHtml(c.nom)}
      </td>
      <td class="px-4 py-3 text-gray-600">${c.telephone ? escHtml(c.telephone) : '<span class="text-gray-300">—</span>'}</td>
      <td class="px-4 py-3 text-gray-600">${c.email ? escHtml(c.email) : '<span class="text-gray-300">—</span>'}</td>
      <td class="px-4 py-3">
        <span class="inline-flex items-center gap-1 bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full text-xs font-medium">
          🌟 ${(c.points || 0).toFixed(0)} pts
        </span>
      </td>
      <td class="px-4 py-3 text-gray-400 text-xs">${formatDate(c.cree_le)}</td>
      <td class="px-4 py-3 text-right">
        <button onclick="event.stopPropagation(); ouvrirFiche(${c.id})"
                class="text-blue-600 hover:underline text-xs mr-3">Fiche</button>
        <button onclick="event.stopPropagation(); chargerPourEdition(${c.id})"
                class="text-gray-600 hover:underline text-xs mr-3">Modifier</button>
        <button onclick="event.stopPropagation(); supprimerClient(${c.id}, '${escHtml(c.nom)}')"
                class="text-red-500 hover:underline text-xs">Supprimer</button>
      </td>
    </tr>
  `).join('');

  // Clic sur la ligne ouvre la fiche
  tbody.querySelectorAll('tr[data-id]').forEach(tr => {
    tr.addEventListener('click', () => ouvrirFiche(parseInt(tr.dataset.id)));
  });
}

// ── Modal Créer / Modifier ────────────────────────────────────────────────────
function ouvrirModal(client = null) {
  const modal = document.getElementById('modal');
  document.getElementById('modal-titre').textContent = client ? 'Modifier le client' : 'Nouveau client';
  document.getElementById('modal-erreur').classList.add('hidden');

  document.getElementById('client-id').value       = client?.id || '';
  document.getElementById('client-prenom').value   = client?.prenom || '';
  document.getElementById('client-nom').value      = client?.nom || '';
  document.getElementById('client-telephone').value = client?.telephone || '';
  document.getElementById('client-email').value    = client?.email || '';
  document.getElementById('client-notes').value    = client?.notes || '';

  modal.classList.remove('hidden');
  document.getElementById('client-nom').focus();
}

function fermerModal() {
  document.getElementById('modal').classList.add('hidden');
}

async function chargerPourEdition(id) {
  try {
    const { client } = await api(`/api/clients/${id}`);
    ouvrirModal(client);
  } catch (err) {
    afficherErreur(err.message);
  }
}

async function sauvegarderClient(e) {
  e.preventDefault();
  const errEl = document.getElementById('modal-erreur');
  errEl.classList.add('hidden');

  const id = document.getElementById('client-id').value;
  const body = {
    nom:       document.getElementById('client-nom').value.trim(),
    prenom:    document.getElementById('client-prenom').value.trim() || null,
    telephone: document.getElementById('client-telephone').value.trim() || null,
    email:     document.getElementById('client-email').value.trim() || null,
    notes:     document.getElementById('client-notes').value.trim() || null,
  };

  try {
    if (id) {
      await api(`/api/clients/${id}`, 'PUT', body);
    } else {
      await api('/api/clients', 'POST', body);
    }
    fermerModal();
    chargerClients();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

// ── Suppression ───────────────────────────────────────────────────────────────
async function supprimerClient(id, nom) {
  if (!confirm(`Supprimer le client "${nom}" ?`)) return;
  try {
    await api(`/api/clients/${id}`, 'DELETE');
    chargerClients();
  } catch (err) {
    afficherErreur(err.message);
  }
}

// ── Fiche client ──────────────────────────────────────────────────────────────
async function ouvrirFiche(id) {
  clientFicheId = id;
  try {
    const { client, achats, stats } = await api(`/api/clients/${id}`);

    document.getElementById('fiche-nom').textContent =
      (client.prenom ? client.prenom + ' ' : '') + client.nom;
    document.getElementById('fiche-tel').textContent =
      [client.telephone, client.email].filter(Boolean).join(' · ');
    document.getElementById('fiche-points').textContent =
      (client.points || 0).toFixed(0) + ' pts';
    document.getElementById('fiche-nb-achats').textContent = stats.nb_achats;
    document.getElementById('fiche-ca').textContent =
      (stats.ca_total || 0).toFixed(2) + ' MAD';

    // Historique achats
    const ficheAchats = document.getElementById('fiche-achats');
    if (!achats.length) {
      ficheAchats.innerHTML = '<p class="text-gray-400 text-xs">Aucun achat enregistré.</p>';
    } else {
      ficheAchats.innerHTML = achats.map(a => `
        <div class="flex justify-between py-1 border-b border-gray-100">
          <span class="text-gray-600">
            Ticket #${a.ticket_numero}
            ${a.promo_code ? `<span class="text-xs bg-green-100 text-green-700 px-1 rounded">${escHtml(a.promo_code)}</span>` : ''}
          </span>
          <div class="text-right">
            <span class="font-medium">${a.total_ttc.toFixed(2)} MAD</span>
            ${a.points_gagnes > 0 ? `<span class="text-yellow-600 text-xs ml-2">+${a.points_gagnes.toFixed(0)} pts</span>` : ''}
          </div>
        </div>
      `).join('');
    }

    // Réinitialiser le formulaire ajustement points
    document.getElementById('points-delta').value = '';
    document.getElementById('points-motif').value = '';
    // Mémoriser l'ID pour le bouton modifier
    document.getElementById('btn-modifier-depuis-fiche').dataset.id = id;

    document.getElementById('modal-fiche').classList.remove('hidden');
  } catch (err) {
    afficherErreur(err.message);
  }
}

function fermerFiche() {
  document.getElementById('modal-fiche').classList.add('hidden');
  clientFicheId = null;
}

async function ajusterPoints() {
  if (!clientFicheId) return;
  const delta  = parseFloat(document.getElementById('points-delta').value);
  const motif  = document.getElementById('points-motif').value.trim() || 'Ajustement manuel';

  if (!Number.isFinite(delta) || delta === 0) {
    alert('Entrez un nombre de points (positif pour ajouter, négatif pour déduire).');
    return;
  }

  try {
    await api(`/api/clients/${clientFicheId}/points`, 'POST', { delta, motif });
    // Rafraîchir la fiche
    await ouvrirFiche(clientFicheId);
    chargerClients();
  } catch (err) {
    alert('Erreur : ' + err.message);
  }
}

// ── Utilitaires ───────────────────────────────────────────────────────────────
function afficherErreur(msg) {
  const el = document.getElementById('erreur');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

function formatDate(isoStr) {
  if (!isoStr) return '—';
  return new Date(isoStr).toLocaleDateString('fr-MA');
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
