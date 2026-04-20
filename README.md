# Caisse-Expert

Logiciel de caisse enregistreuse web universel pour le marché marocain.
S'installe sur un PC Windows et s'adapte à 12 types de commerces (restaurant, café,
boutique, pharmacie, etc.). Les tablettes et smartphones se connectent via le
réseau Wi-Fi local au serveur qui tourne sur le PC caisse.

> **État actuel : Phase 1 — Fondations** (structure projet, base de données,
> authentification, wizard d'installation). Les modules caisse, KDS, PWA, rapports
> arrivent dans les phases suivantes.

---

## Prérequis

- **Windows 10 / 11** (testé sur le PC caisse cible)
- **Node.js LTS ≥ 20.x** — [télécharger ici](https://nodejs.org/)
  (version 20 ou 22 recommandée ; des binaires précompilés de `better-sqlite3`
  existent pour ces versions donc l'installation ne nécessite PAS Visual Studio).

Pour vérifier la version installée, ouvrez un terminal et tapez :

```
node --version
npm --version
```

---

## Installation pas à pas

1. **Cloner ou télécharger le projet** dans `C:\Dev\Caisse-expert-claude`.

2. **Installer les dépendances** (une seule fois) :

   ```
   npm install
   ```

3. **Copier la configuration** : dupliquer `.env.example` et renommer en `.env`
   (si ce n'est pas déjà fait, `.env` est fourni avec des valeurs par défaut).

4. **Générer une clé secrète JWT** (obligatoire, sinon le serveur refuse de démarrer) :

   ```
   npm run secret
   ```

   Copiez la longue chaîne affichée et collez-la à la place de la valeur
   `JWT_SECRET=...` dans `.env`.

5. **Démarrer le serveur** :

   ```
   npm run dev
   ```

   Vous devez voir :

   ```
   [Caisse-Expert] Serveur démarré sur http://localhost:3000
   ```

6. **Ouvrir un navigateur** sur [http://localhost:3000](http://localhost:3000).
   Vous serez automatiquement redirigé vers `/install` (wizard d'installation) car
   aucun commerce n'est encore configuré.

7. **Compléter le wizard** en 4 étapes :
   1. Choix du type d'activité (restaurant, café, boutique, …)
   2. Informations de l'entreprise (ICE, IF, RC, Patente, TVA…)
   3. Création du compte administrateur (username + mot de passe + PIN optionnel)
   4. Terminé → bouton « Aller à la connexion »

8. **Se connecter** avec le compte admin créé. La page d'accueil affiche
   « Bienvenue [prénom] [nom] ». (Les modules caisse seront branchés en Phase 2.)

---

## Tester depuis un autre appareil (tablette, smartphone)

Le serveur écoute sur toutes les interfaces réseau. Pour qu'un téléphone
se connecte, il faut :

1. Être sur le **même réseau Wi-Fi** que le PC caisse.
2. Connaître l'**adresse IP locale** du PC. Dans un terminal Windows :

   ```
   ipconfig
   ```

   Cherchez la ligne `Adresse IPv4` (ex : `192.168.1.42`).

3. Ouvrir sur le téléphone : `http://192.168.1.42:3000`

> ⚠️ Si votre pare-feu Windows demande l'autorisation la première fois,
> autorisez Node.js sur les réseaux **privés** uniquement.

---

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm install` | Installe les dépendances (à faire une fois) |
| `npm run dev` | Démarre le serveur en mode développement (rechargement auto via nodemon) |
| `npm start` | Démarre le serveur en mode production |
| `npm run secret` | Génère une clé `JWT_SECRET` aléatoire solide |

---

## Structure du projet

```
caisse-expert/
├── backend/
│   ├── server.js         Point d'entrée Express
│   ├── database.js       Base SQLite et création des tables
│   ├── config/           Seed des 12 activités
│   ├── routes/           setup.js (wizard), auth.js (login)
│   ├── middleware/       auth, role, bootstrap, logger
│   ├── utils/            jwt, password (bcrypt)
│   └── db/               caisse.db créé au 1er démarrage
├── frontend/
│   ├── install/          Wizard 4 étapes
│   ├── login/            Page de connexion (mot de passe + PIN)
│   ├── accueil/          Page post-login (Phase 2 à venir)
│   ├── js/               api.js, auth-guard.js (helpers partagés)
│   └── css/              styles personnalisés
├── .env                  Configuration locale (NE PAS COMMITER)
├── .env.example          Modèle de configuration
└── package.json
```

---

## Règles importantes (marché marocain)

- Les numéros de ticket sont **séquentiels sans saut** (obligation fiscale).
  Une commande facturée ne peut jamais être supprimée — utilisez le statut
  `annulee` à la place.
- Les mentions légales **ICE, IF, RC, Patente, TVA** sont imprimées sur
  chaque ticket (saisies au wizard).
- Devise par défaut : **MAD** (dirham marocain).
- Langue v1 : **Français** (l'arabe avec RTL est prévu en v2).

---

## Dépannage courant

**« Error: JWT_SECRET doit faire au moins 32 caractères »**
→ Exécutez `npm run secret` et copiez la valeur dans `.env`.

**« npm install échoue sur better-sqlite3 »**
→ Mettez à jour Node.js vers une version LTS récente (≥ 20). Ne PAS installer
   `windows-build-tools` (déprécié).

**« Le téléphone ne se connecte pas à http://192.168.x.x:3000 »**
→ Vérifiez que le téléphone est sur le même Wi-Fi. Autorisez Node.js dans le
   pare-feu Windows pour les réseaux privés.

**« La page /install dit déjà installé mais je veux recommencer »**
→ Supprimez `backend/db/caisse.db` (attention : vous perdrez toutes les données)
   puis relancez `npm run dev`.

---

## Feuille de route

- [x] **Phase 1 — Fondations** : structure, BDD, auth, wizard
- [ ] Phase 2 — Catalogue produits + écran caisse tactile + encaissement
- [ ] Phase 3 — Impression PDF + écran cuisine KDS temps réel
- [ ] Phase 4 — Interface mobile serveur + commande QR client + PWA
- [ ] Phase 5 — Stocks, rapports, SMTP, installeur .exe
