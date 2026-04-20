/**
 * rapports.js — Rapport Z journalier, historique shifts, exports (Phase 5)
 *
 * Onglet 1 : Rapport du jour (sélectionnable) — KPI, ventilation, top produits,
 *             graphique heures, liste tickets. Export PDF (window.print) et CSV.
 * Onglet 2 : Historique des 30 derniers shifts avec rapport par shift.
 */
(function () {
  const $erreur = document.getElementById('erreur');

  // ── Initialisation de la date (aujourd'hui) ────────────────────────────────
  const $date = document.getElementById('input-date');
  $date.value = new Date().toISOString().slice(0, 10);

  // ── Onglets ────────────────────────────────────────────────────────────────
  document.getElementById('tab-journalier').addEventListener('click', () => {
    basculerOnglet('journalier');
  });
  document.getElementById('tab-shifts').addEventListener('click', () => {
    basculerOnglet('shifts');
    chargerShifts();
  });

  function basculerOnglet(onglet) {
    const j = onglet === 'journalier';
    document.getElementById('vue-journalier').classList.toggle('hidden', !j);
    document.getElementById('vue-shifts').classList.toggle('hidden', j);
    document.getElementById('tab-journalier').className =
      j ? 'tab-btn px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white'
        : 'tab-btn px-4 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200';
    document.getElementById('tab-shifts').className =
      !j ? 'tab-btn px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white'
         : 'tab-btn px-4 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200';
  }

  // ── Charger le rapport journalier ──────────────────────────────────────────
  document.getElementById('btn-charger').addEventListener('click', chargerRapport);

  let chartHeures = null;

  async function chargerRapport() {
    $erreur.classList.add('hidden');
    const date = $date.value;
    try {
      const r = await api(`/rapports/journalier?date=${date}`);

      // KPI
      document.getElementById('kpi-tickets').textContent = r.totaux.nb_tickets;
      document.getElementById('kpi-ca').textContent      = (r.totaux.ca_ttc || 0).toFixed(2) + ' MAD';
      document.getElementById('kpi-moyen').textContent   = (r.totaux.ticket_moyen || 0).toFixed(2) + ' MAD';
      document.getElementById('kpi-tva').textContent     = (r.totaux.ca_tva || 0).toFixed(2) + ' MAD';

      // Ventilation
      const $v = document.getElementById('ventilation-table');
      if (!r.ventilation.length) {
        $v.innerHTML = '<p class="text-gray-400 text-sm">Aucune vente ce jour</p>';
      } else {
        $v.innerHTML = `<table class="w-full text-sm">
          <thead class="bg-gray-50"><tr>
            <th class="px-3 py-2 text-left text-gray-600">Mode</th>
            <th class="px-3 py-2 text-right text-gray-600">Total MAD</th>
            <th class="px-3 py-2 text-center text-gray-600">Transactions</th>
          </tr></thead>
          <tbody class="divide-y divide-gray-100">
            ${r.ventilation.map(v => `<tr>
              <td class="px-3 py-2 capitalize">${v.mode}</td>
              <td class="px-3 py-2 text-right font-semibold text-green-700">${Number(v.total).toFixed(2)}</td>
              <td class="px-3 py-2 text-center text-gray-500">${v.nb}</td>
            </tr>`).join('')}
          </tbody>
        </table>`;
      }

      // Top produits
      const $tp = document.getElementById('top-produits-table');
      if (!r.top_produits.length) {
        $tp.innerHTML = '<p class="text-gray-400 text-sm">Aucune vente ce jour</p>';
      } else {
        $tp.innerHTML = `<table class="w-full text-sm">
          <thead class="bg-gray-50"><tr>
            <th class="px-3 py-2 text-left text-gray-600">Produit</th>
            <th class="px-3 py-2 text-right text-gray-600">Qté</th>
            <th class="px-3 py-2 text-right text-gray-600">CA TTC</th>
          </tr></thead>
          <tbody class="divide-y divide-gray-100">
            ${r.top_produits.map((p, i) => `<tr>
              <td class="px-3 py-2"><span class="text-gray-400 text-xs">${i + 1}.</span> ${p.nom}</td>
              <td class="px-3 py-2 text-right text-gray-700">${Number(p.quantite_vendue)}</td>
              <td class="px-3 py-2 text-right font-medium text-green-700">${Number(p.ca_ttc).toFixed(2)}</td>
            </tr>`).join('')}
          </tbody>
        </table>`;
      }

      // Graphique par heure (construit depuis la liste des tickets)
      const heures = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0') + ':00');
      const parHeure = new Array(24).fill(0);
      const caParHeure = new Array(24).fill(0);
      for (const t of r.tickets) {
        const h = parseInt((t.paye_le || '').slice(11, 13), 10);
        if (!isNaN(h)) {
          parHeure[h]++;
          caParHeure[h] += Number(t.total_ttc || 0);
        }
      }

      const ctx = document.getElementById('chart-heures').getContext('2d');
      if (chartHeures) chartHeures.destroy();
      chartHeures = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: heures,
          datasets: [
            {
              label: 'Nb tickets',
              data: parHeure,
              backgroundColor: 'rgba(59, 130, 246, 0.6)',
              yAxisID: 'y',
            },
            {
              label: 'CA (MAD)',
              data: caParHeure.map(v => Math.round(v * 100) / 100),
              type: 'line',
              borderColor: '#16a34a',
              backgroundColor: 'transparent',
              tension: 0.3,
              yAxisID: 'y1',
              pointRadius: 3,
            },
          ],
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          scales: {
            y:  { beginAtZero: true, title: { display: true, text: 'Tickets' } },
            y1: { beginAtZero: true, position: 'right', title: { display: true, text: 'CA MAD' },
                  grid: { drawOnChartArea: false } },
          },
        },
      });

      // Liste des tickets
      const $lt = document.getElementById('liste-tickets');
      if (!r.tickets.length) {
        $lt.innerHTML = '<p class="text-gray-400 text-sm">Aucun ticket ce jour</p>';
      } else {
        $lt.innerHTML = `<table class="w-full text-sm min-w-max">
          <thead class="bg-gray-50"><tr>
            <th class="px-3 py-2 text-left">N° Ticket</th>
            <th class="px-3 py-2 text-left">Heure</th>
            <th class="px-3 py-2 text-right">Total TTC</th>
            <th class="px-3 py-2 text-left">Caissier</th>
          </tr></thead>
          <tbody class="divide-y divide-gray-50">
            ${r.tickets.map(t => `<tr class="hover:bg-gray-50">
              <td class="px-3 py-1.5 font-mono font-bold text-blue-700">#${t.ticket_numero}</td>
              <td class="px-3 py-1.5 text-gray-500">${(t.paye_le || '').slice(11, 16)}</td>
              <td class="px-3 py-1.5 text-right font-semibold">${Number(t.total_ttc).toFixed(2)} MAD</td>
              <td class="px-3 py-1.5 text-gray-500 text-xs">${t.caissier || '—'}</td>
            </tr>`).join('')}
          </tbody>
        </table>`;
      }

    } catch (e) {
      $erreur.textContent = 'Erreur : ' + e.message;
      $erreur.classList.remove('hidden');
    }
  }

  // ── Export PDF (window.print) ──────────────────────────────────────────────
  document.getElementById('btn-pdf').addEventListener('click', () => {
    window.print();
  });

  // ── Export CSV ─────────────────────────────────────────────────────────────
  document.getElementById('btn-csv').addEventListener('click', () => {
    const date = $date.value;
    const token = localStorage.getItem('token');
    // Déclencher le téléchargement via un lien temporaire
    const a = document.createElement('a');
    a.href = `/api/rapports/journalier/export-csv?date=${date}`;
    // On ajoute le token via un header — impossible sur un lien <a>
    // Solution : ouvrir dans un onglet (le token est envoyé par api.js via fetch)
    // Pour un téléchargement direct, on utilise fetch puis createObjectURL
    fetch(`/api/rapports/journalier/export-csv?date=${date}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.blob())
      .then(blob => {
        const url = URL.createObjectURL(blob);
        a.href     = url;
        a.download = `rapport-${date}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      })
      .catch(e => alert('Erreur export : ' + e.message));
  });

  // ── Envoyer par email ──────────────────────────────────────────────────────
  document.getElementById('btn-email-rapport').addEventListener('click', async () => {
    const date = $date.value;
    const email = prompt('Adresse email destinataire :', '');
    if (!email?.trim()) return;
    try {
      const data = await api('/email/rapport', {
        method: 'POST',
        body: { date, emails: [email.trim()] },
      });
      alert('✅ ' + data.message);
    } catch (e) {
      alert('❌ ' + e.message);
    }
  });

  // ── Charger l'historique des shifts ───────────────────────────────────────
  async function chargerShifts() {
    const $container = document.getElementById('tableau-shifts');
    $container.innerHTML = '<p class="text-gray-400 text-sm text-center py-8">Chargement…</p>';
    try {
      const data = await api('/rapports/shifts');
      const shifts = data.shifts || [];

      if (!shifts.length) {
        $container.innerHTML = '<p class="text-gray-400 text-sm text-center py-8">Aucun shift enregistré</p>';
        return;
      }

      $container.innerHTML = `<div class="bg-white rounded-xl shadow overflow-hidden">
        <table class="w-full text-sm">
          <thead class="bg-gray-50 text-gray-600">
            <tr>
              <th class="px-4 py-3 text-left">Caissier</th>
              <th class="px-4 py-3 text-left">Ouverture</th>
              <th class="px-4 py-3 text-left">Fermeture</th>
              <th class="px-4 py-3 text-right">Fond de caisse</th>
              <th class="px-4 py-3 text-right">Tickets</th>
              <th class="px-4 py-3 text-right">CA TTC</th>
              <th class="px-4 py-3">Statut</th>
              <th class="px-4 py-3 text-right no-print">Rapport Z</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100">
            ${shifts.map(s => `<tr class="${!s.fermeture ? 'bg-green-50' : ''}">
              <td class="px-4 py-3 font-medium text-gray-800">${s.caissier_nom || '—'}</td>
              <td class="px-4 py-3 text-gray-500 text-xs">${(s.ouverture || '').slice(0, 16)}</td>
              <td class="px-4 py-3 text-gray-500 text-xs">${(s.fermeture || '').slice(0, 16) || '—'}</td>
              <td class="px-4 py-3 text-right text-gray-600">${Number(s.fond_caisse || 0).toFixed(2)} MAD</td>
              <td class="px-4 py-3 text-right">${s.nb_tickets}</td>
              <td class="px-4 py-3 text-right font-semibold text-green-700">${Number(s.ca_ttc || 0).toFixed(2)} MAD</td>
              <td class="px-4 py-3">
                ${!s.fermeture
                  ? '<span class="px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-700">Ouvert</span>'
                  : '<span class="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-500">Fermé</span>'}
              </td>
              <td class="px-4 py-3 text-right no-print">
                <button class="btn-rapport-z text-blue-600 hover:underline text-xs" data-id="${s.id}">
                  📄 Rapport Z
                </button>
              </td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

      $container.querySelectorAll('.btn-rapport-z').forEach(btn => {
        btn.addEventListener('click', () => afficherRapportZ(btn.dataset.id));
      });
    } catch (e) {
      $container.innerHTML = `<p class="text-red-500 text-sm text-center py-4">${e.message}</p>`;
    }
  }

  // ── Rapport Z d'un shift (s'ouvre dans un nouvel onglet pour impression) ──
  async function afficherRapportZ(shiftId) {
    try {
      const r = await api(`/rapports/shifts/${shiftId}`);
      const b = r.business || {};
      const s = r.shift    || {};
      const t = r.totaux   || {};
      const v = r.ventilation || [];
      const tp = r.top_produits || [];

      const ventHtml = v.map(x => `
        <tr><td style="padding:4px 12px;border:1px solid #e5e7eb">${x.mode}</td>
            <td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${Number(x.total).toFixed(2)} MAD</td>
            <td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:center">${x.nb}</td>
        </tr>`).join('');

      const topHtml = tp.map((p, i) => `
        <tr><td style="padding:4px 12px;border:1px solid #e5e7eb">${i + 1}. ${p.nom}</td>
            <td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:center">${Number(p.quantite_vendue)}</td>
            <td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${Number(p.ca_ttc).toFixed(2)} MAD</td>
        </tr>`).join('');

      const html = `<!DOCTYPE html><html lang="fr"><head>
        <meta charset="UTF-8"><title>Rapport Z — Shift #${shiftId}</title>
        <style>
          body{font-family:sans-serif;max-width:600px;margin:auto;padding:20px;color:#1f2937}
          h1{font-size:1.4rem;color:#1e3a5f;margin-bottom:4px}
          .sub{color:#6b7280;font-size:.85rem}
          table{width:100%;border-collapse:collapse;margin-top:12px}
          th{background:#f3f4f6;padding:4px 12px;border:1px solid #e5e7eb;text-align:left;font-size:.85rem}
          hr{border-color:#e5e7eb;margin:16px 0}
          @media print{button{display:none}}
        </style>
      </head><body>
        <h1>Rapport Z — ${b.nom || 'Caisse-Expert'}</h1>
        <p class="sub">Shift #${shiftId} — ${s.caissier_nom || ''}</p>
        <p class="sub">Ouverture : ${(s.ouverture || '').slice(0, 16)} |
           Fermeture : ${(s.fermeture || '—').slice(0, 16)}</p>
        <hr>
        <table>
          <tr><th>Fond de caisse</th><td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${Number(t.fond_caisse || 0).toFixed(2)} MAD</td></tr>
          <tr><th>Tickets payés</th><td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${t.nb_tickets}</td></tr>
          <tr><th>CA HT</th><td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${Number(t.ca_ht || 0).toFixed(2)} MAD</td></tr>
          <tr><th>TVA</th><td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${Number(t.ca_tva || 0).toFixed(2)} MAD</td></tr>
          <tr style="background:#dcfce7"><th>CA TTC</th><td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right;font-weight:bold">${Number(t.ca_ttc || 0).toFixed(2)} MAD</td></tr>
          <tr><th>Ticket moyen</th><td style="padding:4px 12px;border:1px solid #e5e7eb;text-align:right">${Number(t.ticket_moyen || 0).toFixed(2)} MAD</td></tr>
        </table>
        ${v.length ? `
        <h3 style="margin-top:20px;font-size:1rem">Ventilation paiements</h3>
        <table>
          <tr><th>Mode</th><th style="text-align:right">Total</th><th style="text-align:center">Nb</th></tr>
          ${ventHtml}
        </table>` : ''}
        ${tp.length ? `
        <h3 style="margin-top:20px;font-size:1rem">Top produits</h3>
        <table>
          <tr><th>Produit</th><th style="text-align:center">Qté</th><th style="text-align:right">CA</th></tr>
          ${topHtml}
        </table>` : ''}
        <p style="margin-top:24px;color:#6b7280;font-size:.75rem">Imprimé depuis Caisse-Expert le ${new Date().toLocaleString('fr-FR')}</p>
        <button onclick="window.print()" style="margin-top:16px;padding:8px 20px;cursor:pointer;background:#1e3a5f;color:#fff;border:none;border-radius:6px">
          🖨️ Imprimer
        </button>
        <script>window.onload=()=>window.print();<\/script>
      </body></html>`;

      const win = window.open('', '_blank');
      win.document.write(html);
      win.document.close();
    } catch (e) {
      alert('Erreur : ' + e.message);
    }
  }

  // ── Chargement initial ─────────────────────────────────────────────────────
  chargerRapport();

})();
