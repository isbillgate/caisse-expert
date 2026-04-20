/**
 * ============================================================================
 *  dashboard.js — Tableau de bord statistique (Phase 7)
 * ============================================================================
 *
 *  Charge en parallèle toutes les données du dashboard :
 *    - KPI (CA, tickets, articles, shift)
 *    - Graphique ventes par heure (Chart.js)
 *    - Top produits
 *    - Ventilation paiements (doughnut)
 *    - Ventilation catégories (doughnut)
 *    - Par employé
 *    - Évolution 30 jours (line chart)
 *    - Alertes stock en temps réel
 *
 *  Actualisation automatique toutes les 60 secondes.
 * ============================================================================
 */
(function () {

  // ── État ────────────────────────────────────────────────────────────────────
  let dateSelectionnee = new Date().toISOString().slice(0, 10);
  let chartHeures      = null;
  let chartPaiements   = null;
  let chartCategories  = null;
  let chartEvolution   = null;
  let timerAcutalisation = null;

  // ── Initialisation ──────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('input-date').value = dateSelectionnee;
    document.getElementById('input-date').addEventListener('change', e => {
      dateSelectionnee = e.target.value;
      chargerTout();
    });
    document.getElementById('btn-actualiser').addEventListener('click', chargerTout);
    document.getElementById('select-periode-top').addEventListener('change', chargerTopProduits);
    document.getElementById('select-jours-evol').addEventListener('change', chargerEvolution);

    chargerTout();

    // Rafraîchissement automatique toutes les 60 secondes
    timerAcutalisation = setInterval(chargerTout, 60_000);
  });

  // ── Chargement principal (parallèle) ─────────────────────────────────────────
  async function chargerTout() {
    // Toutes les requêtes en parallèle pour la rapidité
    await Promise.all([
      chargerResume(),
      chargerParHeure(),
      chargerTopProduits(),
      chargerPaiements(),
      chargerCategories(),
      chargerParEmploye(),
      chargerEvolution(),
      chargerAlertes(),
    ]);
  }

  // ── KPI du jour ──────────────────────────────────────────────────────────────
  async function chargerResume() {
    try {
      const d = await api(`/dashboard/resume?date=${dateSelectionnee}`);

      document.getElementById('kpi-ca').textContent = formatMAD(d.ca_ttc);

      // Évolution vs J-1
      const evolEl = document.getElementById('kpi-ca-evol');
      if (d.evol_ca !== null && d.evol_ca !== undefined) {
        const signe = d.evol_ca >= 0 ? '+' : '';
        evolEl.textContent  = `${signe}${d.evol_ca}% vs hier (${formatMAD(d.ca_j1)})`;
        evolEl.className    = `text-xs mt-1 font-medium ${d.evol_ca >= 0 ? 'evolution-pos' : 'evolution-neg'}`;
      } else {
        evolEl.textContent = 'Pas de données J-1';
        evolEl.className   = 'text-xs mt-1 text-gray-400';
      }

      document.getElementById('kpi-tickets').textContent = d.nb_commandes_payees;
      document.getElementById('kpi-ticket-moyen').textContent =
        `Ticket moyen : ${formatMAD(d.ticket_moyen)}`;

      document.getElementById('kpi-articles').textContent = d.nb_articles;
      document.getElementById('kpi-clients-servis').textContent =
        d.nb_clients_servis > 0
          ? `${d.nb_clients_servis} client${d.nb_clients_servis > 1 ? 's' : ''} fidélité`
          : `${d.nb_annulations > 0 ? d.nb_annulations + ' annulation(s)' : 'Aucune annulation'}`;

      const shiftEl  = document.getElementById('kpi-shift');
      const detailEl = document.getElementById('kpi-shift-detail');
      if (d.shift_ouvert) {
        shiftEl.textContent  = '🟢 Ouverte';
        shiftEl.className    = 'text-lg font-bold text-green-700';
        detailEl.textContent = 'Session caisse active';
        detailEl.className   = 'text-xs mt-1 text-green-500';
      } else {
        shiftEl.textContent  = '🔴 Fermée';
        shiftEl.className    = 'text-lg font-bold text-red-500';
        detailEl.textContent = 'Aucune session ouverte';
        detailEl.className   = 'text-xs mt-1 text-gray-400';
      }
    } catch (e) {
      console.error('chargerResume:', e);
    }
  }

  // ── Graphique ventes par heure ───────────────────────────────────────────────
  async function chargerParHeure() {
    try {
      const d = await api(`/dashboard/par-heure?date=${dateSelectionnee}`);
      const labels = d.par_heure.map(h => h.label);
      const caData = d.par_heure.map(h => h.ca_ttc);
      const nbData = d.par_heure.map(h => h.nb_tickets);

      if (chartHeures) chartHeures.destroy();
      const ctx = document.getElementById('chart-heures').getContext('2d');
      chartHeures = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'CA (MAD)',
              data: caData,
              backgroundColor: 'rgba(59,130,246,0.7)',
              yAxisID: 'y',
            },
            {
              label: 'Tickets',
              data: nbData,
              type: 'line',
              borderColor: '#f59e0b',
              backgroundColor: 'transparent',
              tension: 0.3,
              pointRadius: 3,
              yAxisID: 'y2',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { font: { size: 11 } } } },
          scales: {
            y:  { position: 'left',  ticks: { font: { size: 10 } } },
            y2: { position: 'right', ticks: { font: { size: 10 } }, grid: { drawOnChartArea: false } },
          },
        },
      });
    } catch (e) { console.error('chargerParHeure:', e); }
  }

  // ── Top produits ─────────────────────────────────────────────────────────────
  async function chargerTopProduits() {
    const periode = document.getElementById('select-periode-top').value;
    try {
      const d = await api(`/dashboard/top-produits?date=${dateSelectionnee}&periode=${periode}&n=10`);
      const el = document.getElementById('liste-top-produits');

      if (!d.top_produits.length) {
        el.innerHTML = '<p class="text-gray-400 text-xs text-center py-4">Aucune vente</p>';
        return;
      }

      const max = d.top_produits[0]?.ca_ttc || 1;
      el.innerHTML = d.top_produits.map((p, i) => {
        const pct = Math.round((p.ca_ttc / max) * 100);
        const couleur = p.couleur || '#6b7280';
        return `
          <div class="flex items-center gap-2">
            <span class="w-5 text-gray-400 text-xs font-mono">${i + 1}</span>
            <div class="flex-1">
              <div class="flex justify-between mb-0.5">
                <span class="font-medium text-gray-800 truncate max-w-[120px]">${escHtml(p.produit)}</span>
                <span class="text-gray-500 text-xs">${p.qte_vendue} × ${p.ca_ttc.toFixed(2)} MAD</span>
              </div>
              <div class="h-1.5 rounded-full bg-gray-100">
                <div class="h-1.5 rounded-full" style="width:${pct}%;background:${couleur}"></div>
              </div>
            </div>
          </div>`;
      }).join('');
    } catch (e) { console.error('chargerTopProduits:', e); }
  }

  // ── Ventilation paiements (doughnut) ─────────────────────────────────────────
  async function chargerPaiements() {
    try {
      const d = await api(`/dashboard/resume?date=${dateSelectionnee}`);
      const especes = d.ca_especes || 0;
      const carte   = d.ca_carte   || 0;
      const autres  = d.ca_autres  || 0;

      if (chartPaiements) chartPaiements.destroy();
      const ctx = document.getElementById('chart-paiements').getContext('2d');
      chartPaiements = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels:   ['Espèces', 'Carte', 'Autres'],
          datasets: [{
            data:            [especes, carte, autres],
            backgroundColor: ['#22c55e', '#3b82f6', '#a855f7'],
            borderWidth:     2,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom', labels: { font: { size: 10 }, padding: 8 } },
            tooltip: {
              callbacks: {
                label: ctx => ` ${ctx.label}: ${ctx.raw.toFixed(2)} MAD`,
              },
            },
          },
        },
      });
    } catch (e) { console.error('chargerPaiements:', e); }
  }

  // ── Ventilation catégories (doughnut) ─────────────────────────────────────────
  async function chargerCategories() {
    try {
      const d = await api(`/dashboard/par-categorie?date=${dateSelectionnee}`);
      const cats = d.par_categorie || [];

      if (chartCategories) chartCategories.destroy();
      const ctx = document.getElementById('chart-categories').getContext('2d');

      if (!cats.length) {
        ctx.canvas.parentElement.innerHTML =
          '<p class="text-gray-400 text-xs text-center pt-16">Aucune donnée</p>';
        return;
      }

      chartCategories = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels:   cats.map(c => c.categorie),
          datasets: [{
            data:            cats.map(c => c.ca_ttc),
            backgroundColor: cats.map(c => c.couleur || '#9ca3af'),
            borderWidth:     2,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'bottom', labels: { font: { size: 10 }, padding: 6 } },
            tooltip: {
              callbacks: {
                label: ctx => ` ${ctx.label}: ${ctx.raw.toFixed(2)} MAD (${cats[ctx.dataIndex]?.pourcent || 0}%)`,
              },
            },
          },
        },
      });
    } catch (e) { console.error('chargerCategories:', e); }
  }

  // ── Par employé ───────────────────────────────────────────────────────────────
  async function chargerParEmploye() {
    try {
      const d = await api(`/dashboard/par-employe?date=${dateSelectionnee}`);
      const el = document.getElementById('liste-employes');

      if (!d.par_employe.length) {
        el.innerHTML = '<p class="text-gray-400 text-xs text-center py-4">Aucune vente</p>';
        return;
      }

      const maxCA = d.par_employe[0]?.ca_ttc || 1;
      el.innerHTML = d.par_employe.map(e => `
        <div class="flex items-center gap-2">
          <div class="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center text-xs font-bold text-blue-700">
            ${escHtml((e.employe || '?')[0])}
          </div>
          <div class="flex-1">
            <div class="flex justify-between">
              <span class="text-gray-800 font-medium truncate max-w-[100px]">${escHtml(e.employe)}</span>
              <span class="text-gray-500 text-xs">${e.nb_tickets} tickets</span>
            </div>
            <div class="flex items-center gap-1 mt-0.5">
              <div class="flex-1 h-1.5 bg-gray-100 rounded-full">
                <div class="h-1.5 bg-blue-500 rounded-full" style="width:${Math.round(e.ca_ttc/maxCA*100)}%"></div>
              </div>
              <span class="text-xs text-gray-500">${e.ca_ttc.toFixed(0)} MAD</span>
            </div>
          </div>
        </div>
      `).join('');
    } catch (e) { console.error('chargerParEmploye:', e); }
  }

  // ── Évolution CA sur N jours ──────────────────────────────────────────────────
  async function chargerEvolution() {
    const jours = parseInt(document.getElementById('select-jours-evol').value, 10) || 30;
    try {
      const d = await api(`/dashboard/evolution?jours=${jours}`);
      const labels = d.evolution.map(e => {
        const [, m, j] = e.jour.split('-');
        return `${j}/${m}`;
      });
      const caData = d.evolution.map(e => e.ca_ttc);
      const nbData = d.evolution.map(e => e.nb_tickets);

      if (chartEvolution) chartEvolution.destroy();
      const ctx = document.getElementById('chart-evolution').getContext('2d');
      chartEvolution = new Chart(ctx, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label:           'CA TTC (MAD)',
              data:            caData,
              borderColor:     '#3b82f6',
              backgroundColor: 'rgba(59,130,246,0.1)',
              fill:            true,
              tension:         0.3,
              pointRadius:     jours <= 14 ? 4 : 2,
              yAxisID:         'y',
            },
            {
              label:       'Nb tickets',
              data:        nbData,
              borderColor: '#f59e0b',
              backgroundColor: 'transparent',
              tension:     0.3,
              pointRadius: jours <= 14 ? 3 : 1,
              borderDash:  [4, 4],
              yAxisID:     'y2',
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { labels: { font: { size: 11 } } } },
          scales: {
            x:  { ticks: { maxTicksLimit: 10, font: { size: 10 } } },
            y:  { position: 'left',  ticks: { font: { size: 10 } } },
            y2: { position: 'right', ticks: { font: { size: 10 } }, grid: { drawOnChartArea: false } },
          },
        },
      });
    } catch (e) { console.error('chargerEvolution:', e); }
  }

  // ── Alertes en temps réel ─────────────────────────────────────────────────────
  async function chargerAlertes() {
    try {
      const d = await api('/dashboard/live');
      const el = document.getElementById('bloc-alertes');
      const alertes = [];

      if (d.nb_ruptures > 0) {
        alertes.push(`
          <div class="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-2 text-sm text-red-800">
            🚨 <strong>${d.nb_ruptures} produit${d.nb_ruptures > 1 ? 's' : ''} en rupture de stock</strong>
            <a href="/admin/stocks.html" class="ml-auto text-red-600 underline text-xs">Voir stocks →</a>
          </div>`);
      }
      if (d.nb_alertes_stock > 0) {
        alertes.push(`
          <div class="flex items-center gap-2 bg-orange-50 border border-orange-200 rounded-lg px-4 py-2 text-sm text-orange-800">
            ⚠️ <strong>${d.nb_alertes_stock} produit${d.nb_alertes_stock > 1 ? 's' : ''} sous le seuil d'alerte</strong>
            <a href="/admin/stocks.html" class="ml-auto text-orange-600 underline text-xs">Voir stocks →</a>
          </div>`);
      }
      if (d.nb_ouvertes > 0) {
        alertes.push(`
          <div class="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-lg px-4 py-2 text-sm text-blue-800">
            🛒 <strong>${d.nb_ouvertes} commande${d.nb_ouvertes > 1 ? 's' : ''} en attente de paiement</strong>
          </div>`);
      }

      if (alertes.length) {
        el.innerHTML = `<div class="space-y-2 mb-4">${alertes.join('')}</div>`;
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    } catch (_) {}
  }

  // ── Utilitaires ───────────────────────────────────────────────────────────────
  function formatMAD(val) {
    return Number(val || 0).toLocaleString('fr-MA', {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    }) + ' MAD';
  }

  function escHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

})();
