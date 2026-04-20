/**
 * ============================================================================
 *  frontend/js/api.js — Helper pour les appels API
 * ============================================================================
 *
 *  Cette fonction `api()` enveloppe `fetch()` pour :
 *    - préfixer automatiquement par `/api`
 *    - injecter l'en-tête Authorization: Bearer <token> s'il existe en
 *      localStorage
 *    - sérialiser le corps en JSON et poser le Content-Type
 *    - gérer uniformément les erreurs (code 401 → renvoie vers /login)
 *
 *  Usage :
 *    const data = await api('/auth/login', {
 *      method: 'POST',
 *      body: { mode: 'password', username, password }
 *    });
 * ============================================================================
 */

async function api(chemin, options = {}) {
  const {
    method = 'GET',
    body = null,
    headers = {},
  } = options;

  const token = localStorage.getItem('token');

  const finalHeaders = {
    'Content-Type': 'application/json',
    ...headers,
  };
  if (token) {
    finalHeaders['Authorization'] = 'Bearer ' + token;
  }

  const url = chemin.startsWith('/api') ? chemin : '/api' + chemin;

  const response = await fetch(url, {
    method,
    headers: finalHeaders,
    body: body ? JSON.stringify(body) : null,
  });

  // 204 No Content = pas de corps JSON à parser
  if (response.status === 204) {
    return { ok: true };
  }

  let data = null;
  try {
    data = await response.json();
  } catch (_e) {
    // Si le corps n'est pas du JSON, on le laisse à null
  }

  if (!response.ok) {
    // Gestion spéciale du 401 : token expiré → vider et renvoyer au login
    if (response.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      // On évite de boucler si on est déjà sur /login
      if (!location.pathname.startsWith('/login')) {
        location.href = '/login';
        // On ne rejette pas l'erreur : la page va changer
        return data;
      }
    }
    const err = new Error((data && data.error) || `Erreur ${response.status}`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

// Exposition globale pour les pages qui ne sont pas des modules
window.api = api;
