/**
 * email-config.js — Configuration SMTP et envoi de rapports (Phase 5)
 */
(function () {
  const $erreur = document.getElementById('erreur');
  const $succes = document.getElementById('succes');

  function affErr(msg) { $erreur.textContent = msg; $erreur.classList.remove('hidden'); $succes.classList.add('hidden'); }
  function affOK(msg)  { $succes.textContent = msg; $succes.classList.remove('hidden'); $erreur.classList.add('hidden'); }
  function masq()      { $erreur.classList.add('hidden'); $succes.classList.add('hidden'); }

  // Initialiser la date d'aujourd'hui
  document.getElementById('email-date').value = new Date().toISOString().slice(0, 10);

  // ── Charger la config existante ────────────────────────────────────────────
  async function charger() {
    try {
      const data = await api('/email/config');
      const c = data.config;
      if (c) {
        document.getElementById('smtp-host').value      = c.smtp_host     || '';
        document.getElementById('smtp-port').value      = c.smtp_port     || 587;
        document.getElementById('smtp-user').value      = c.smtp_user     || '';
        document.getElementById('smtp-from-email').value = c.from_email   || '';
        document.getElementById('smtp-from-nom').value  = c.from_nom      || '';
        document.getElementById('smtp-actif').checked   = !!c.actif;
        document.getElementById('pass-statut').textContent =
          c.smtp_pass_defini ? '(mot de passe défini — laisser vide pour conserver)' : '(non défini)';
      }
    } catch (e) {
      affErr('Erreur de chargement : ' + e.message);
    }
  }

  // ── Sauvegarder la config ──────────────────────────────────────────────────
  document.getElementById('form-smtp').addEventListener('submit', async e => {
    e.preventDefault();
    masq();
    const body = {
      smtp_host:  document.getElementById('smtp-host').value.trim(),
      smtp_port:  parseInt(document.getElementById('smtp-port').value, 10) || 587,
      smtp_user:  document.getElementById('smtp-user').value.trim(),
      smtp_pass:  document.getElementById('smtp-pass').value, // vide = conserver
      from_email: document.getElementById('smtp-from-email').value.trim(),
      from_nom:   document.getElementById('smtp-from-nom').value.trim(),
      actif:      document.getElementById('smtp-actif').checked,
    };
    try {
      await api('/email/config', { method: 'PUT', body });
      affOK('✅ Configuration SMTP sauvegardée');
      document.getElementById('smtp-pass').value = '';
      charger(); // Recharger pour mettre à jour le statut mot de passe
    } catch (e) {
      affErr(e.message);
    }
  });

  // ── Tester la connexion SMTP ───────────────────────────────────────────────
  document.getElementById('btn-test-smtp').addEventListener('click', async () => {
    masq();
    const $btn = document.getElementById('btn-test-smtp');
    $btn.disabled = true;
    $btn.textContent = '…';
    try {
      const data = await api('/email/test', {
        method: 'POST',
        body: { email: document.getElementById('smtp-from-email').value || undefined },
      });
      affOK('✅ ' + data.message);
    } catch (e) {
      affErr('❌ ' + e.message);
    } finally {
      $btn.disabled = false;
      $btn.textContent = '🧪 Tester la connexion';
    }
  });

  // ── Envoyer un rapport manuellement ───────────────────────────────────────
  document.getElementById('btn-envoyer-rapport').addEventListener('click', async () => {
    masq();
    const email = document.getElementById('email-test-dest').value.trim();
    const date  = document.getElementById('email-date').value;
    if (!email) { affErr('Veuillez saisir une adresse email'); return; }
    const $btn = document.getElementById('btn-envoyer-rapport');
    $btn.disabled = true;
    $btn.textContent = '…';
    try {
      const data = await api('/email/rapport', {
        method: 'POST',
        body: { date, emails: [email] },
      });
      affOK('✅ ' + data.message);
    } catch (e) {
      affErr('❌ ' + e.message);
    } finally {
      $btn.disabled = false;
      $btn.textContent = '📤 Envoyer';
    }
  });

  charger();
})();
