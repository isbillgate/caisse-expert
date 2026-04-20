/**
 * settings.js — Logique de la page Paramètres système (Phase 7)
 *
 * API consommées :
 *   GET/PUT  /api/settings/business  → objet business brut (colonnes DB)
 *   POST     /api/settings/logo      → { success, logo: '/img/logo.png' }
 *   GET/PUT  /api/settings/ticket    → objet business (sous-ensemble)
 *   GET      /api/settings/export/*  → fichier binaire (Blob)
 *   POST     /api/settings/import/produits → { success, nb_crees, nb_mis_a_jour, nb_erreurs, erreurs[] }
 */

const token = localStorage.getItem('token');

/* ── Helper fetch authentifié ──────────────────────────────────────── */
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/* ── Notification centrale ─────────────────────────────────────────── */
function notif(msg, ok = true) {
  const el = document.getElementById('notif');
  el.textContent = msg;
  el.className = `mb-4 px-4 py-2 rounded text-sm ${ok
    ? 'bg-green-100 text-green-800'
    : 'bg-red-100 text-red-800'}`;
  el.classList.remove('hidden');
  clearTimeout(notif._timer);
  notif._timer = setTimeout(() => el.classList.add('hidden'), 4000);
}

/* ══════════════════════════════════════════════════════════════════════
   SECTION 1 — Informations du commerce
   La route GET /api/settings/business retourne l'objet business brut.
   Les colonnes DB sont : nom, activite, adresse, ville, telephone,
   email, ice, if_fiscal, rc, patente, taux_tva, devise, logo …
   ══════════════════════════════════════════════════════════════════════ */

async function chargerBusiness() {
  try {
    // La route retourne l'objet directement (pas enveloppé dans { business })
    const b = await apiFetch('/api/settings/business');

    document.getElementById('b-nom').value       = b.nom        || '';
    document.getElementById('b-activite').value  = b.activite   || '';
    document.getElementById('b-adresse').value   = b.adresse    || '';
    document.getElementById('b-ville').value     = b.ville      || '';
    document.getElementById('b-telephone').value = b.telephone  || '';
    document.getElementById('b-email').value     = b.email      || '';
    document.getElementById('b-ice').value       = b.ice        || '';
    document.getElementById('b-if').value        = b.if_fiscal  || '';  // colonne DB : if_fiscal
    document.getElementById('b-rc').value        = b.rc         || '';
    document.getElementById('b-patente').value   = b.patente    || '';
    document.getElementById('b-tva').value       = b.taux_tva   ?? 20;
    document.getElementById('b-devise').value    = b.devise     || 'MAD';

    // Afficher le logo existant si présent
    if (b.logo) afficherLogo(b.logo);
  } catch (e) {
    notif('Erreur chargement informations : ' + e.message, false);
  }
}

document.getElementById('form-business').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    nom:       document.getElementById('b-nom').value.trim(),
    activite:  document.getElementById('b-activite').value.trim(),
    adresse:   document.getElementById('b-adresse').value.trim(),
    ville:     document.getElementById('b-ville').value.trim(),
    telephone: document.getElementById('b-telephone').value.trim(),
    email:     document.getElementById('b-email').value.trim(),
    ice:       document.getElementById('b-ice').value.trim(),
    if_fiscal: document.getElementById('b-if').value.trim(),   // nom de colonne DB
    rc:        document.getElementById('b-rc').value.trim(),
    patente:   document.getElementById('b-patente').value.trim(),
    taux_tva:  parseFloat(document.getElementById('b-tva').value) || 20,
    devise:    document.getElementById('b-devise').value,
  };

  try {
    await apiFetch('/api/settings/business', {
      method: 'PUT',
      body:   JSON.stringify(payload),
    });
    notif('✅ Informations du commerce sauvegardées.');
  } catch (e) {
    notif('Erreur : ' + e.message, false);
  }
});

/* ══════════════════════════════════════════════════════════════════════
   SECTION 2a — Logo
   POST /api/settings/logo → { success: true, logo: '/img/logo.png' }
   ══════════════════════════════════════════════════════════════════════ */

function afficherLogo(url) {
  const img         = document.getElementById('apercu-logo');
  const placeholder = document.getElementById('logo-placeholder');
  img.src = url;
  img.classList.remove('hidden');
  placeholder.classList.add('hidden');
}

// Prévisualisation locale avant upload
document.getElementById('input-logo').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (file.size > 500 * 1024) {
    notif('❌ Le fichier dépasse 500 Ko. Choisissez une image plus petite.', false);
    e.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = (ev) => afficherLogo(ev.target.result);
  reader.readAsDataURL(file);
});

document.getElementById('btn-upload-logo').addEventListener('click', async () => {
  const input = document.getElementById('input-logo');
  const file  = input.files[0];
  if (!file) {
    notif('Veuillez sélectionner un fichier image.', false);
    return;
  }

  const formData = new FormData();
  formData.append('logo', file);

  try {
    // Pas de Content-Type sur FormData (le navigateur le gère)
    const res = await fetch('/api/settings/logo', {
      method:  'POST',
      headers: { Authorization: `Bearer ${token}` },
      body:    formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    // La réponse contient { success: true, logo: '/img/logo.png' }
    afficherLogo(data.logo);
    notif('✅ Logo téléversé avec succès.');
    input.value = '';
  } catch (e) {
    notif('Erreur téléversement : ' + e.message, false);
  }
});

/* ══════════════════════════════════════════════════════════════════════
   SECTION 2b — Personnalisation du ticket
   GET /api/settings/ticket → objet business (sous-ensemble)
   Colonnes : ticket_prefix, slogan, ticket_bas_de_page
   ══════════════════════════════════════════════════════════════════════ */

async function chargerTicket() {
  try {
    // La route retourne l'objet directement (pas enveloppé dans { ticket })
    const t = await apiFetch('/api/settings/ticket');

    document.getElementById('t-prefix').value = t.ticket_prefix      || 'T';
    document.getElementById('t-slogan').value = t.slogan             || '';
    document.getElementById('t-bas').value    = t.ticket_bas_de_page || '';
  } catch (e) {
    notif('Erreur chargement ticket : ' + e.message, false);
  }
}

document.getElementById('form-ticket').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    ticket_prefix:      document.getElementById('t-prefix').value.trim() || 'T',
    slogan:             document.getElementById('t-slogan').value.trim(),
    ticket_bas_de_page: document.getElementById('t-bas').value.trim(),
  };

  try {
    await apiFetch('/api/settings/ticket', {
      method: 'PUT',
      body:   JSON.stringify(payload),
    });
    notif('✅ Personnalisation du ticket sauvegardée.');
  } catch (e) {
    notif('Erreur : ' + e.message, false);
  }
});

/* ══════════════════════════════════════════════════════════════════════
   SECTION 3 — Import / Export
   ══════════════════════════════════════════════════════════════════════ */

/** Télécharge un fichier depuis une route protégée */
async function exporterFichier(url, nomFichier) {
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = href;
    a.download = nomFichier;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(href);
  } catch (e) {
    notif('Erreur export : ' + e.message, false);
  }
}

document.getElementById('btn-export-produits').addEventListener('click', () => {
  exporterFichier('/api/settings/export/produits', 'produits.csv');
});

document.getElementById('btn-export-clients').addEventListener('click', () => {
  exporterFichier('/api/settings/export/clients', 'clients.csv');
});

// Backup DB (affiché seulement pour admin — voir appliquerPermissions())
document.getElementById('btn-backup')?.addEventListener('click', () => {
  exporterFichier('/api/settings/export/backup', 'backup-caisse.db');
});

/* ── Import CSV produits ── */
document.getElementById('btn-import-csv').addEventListener('click', async () => {
  const input = document.getElementById('input-csv');
  const zone  = document.getElementById('resultat-import');
  const file  = input.files[0];

  if (!file) {
    notif('Veuillez sélectionner un fichier CSV.', false);
    return;
  }

  zone.classList.remove('hidden');
  zone.className  = 'mt-2 text-xs text-gray-500';
  zone.textContent = '⏳ Import en cours…';

  const formData = new FormData();
  formData.append('fichier', file);

  try {
    const res  = await fetch('/api/settings/import/produits', {
      method:  'POST',
      headers: { Authorization: `Bearer ${token}` },
      body:    formData,
    });
    // La réponse contient : { success, nb_crees, nb_mis_a_jour, nb_erreurs, erreurs[] }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    const lignes = [
      `✅ Import terminé`,
      `• Créés : ${data.nb_crees ?? 0}`,
      `• Mis à jour : ${data.nb_mis_a_jour ?? 0}`,
      `• Erreurs : ${data.nb_erreurs ?? 0}`,
    ];
    if (data.erreurs?.length) {
      lignes.push('⚠️ Détail :', ...data.erreurs.slice(0, 5));
    }

    zone.className = 'mt-2 text-xs text-green-700 bg-green-50 rounded p-2';
    zone.innerHTML = lignes.map(l => `<div>${escHtml(l)}</div>`).join('');
    input.value    = '';
    notif(`✅ Import terminé — ${data.nb_crees ?? 0} créés, ${data.nb_mis_a_jour ?? 0} mis à jour.`);
  } catch (e) {
    zone.className  = 'mt-2 text-xs text-red-700 bg-red-50 rounded p-2';
    zone.textContent = '❌ ' + e.message;
    notif('Erreur import : ' + e.message, false);
  }
});

/* ══════════════════════════════════════════════════════════════════════
   SECTION 4 — Permissions selon le rôle
   Le bloc Backup est masqué par défaut (HTML : hidden) — on l'affiche
   uniquement si le token indique role = 'admin'.
   ══════════════════════════════════════════════════════════════════════ */

function appliquerPermissions() {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    if (payload.role === 'admin') {
      document.getElementById('bloc-backup')?.classList.remove('hidden');
    }
  } catch {
    // Token malformé — on ignore silencieusement
  }
}

/* ── Petit helper pour éviter les injections XSS dans innerHTML ── */
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/* ══════════════════════════════════════════════════════════════════════
   INITIALISATION
   ══════════════════════════════════════════════════════════════════════ */
(async function init() {
  appliquerPermissions();
  // Charger business et ticket en parallèle
  await Promise.all([
    chargerBusiness(),
    chargerTicket(),
  ]);
})();
