# Juice IA

Une petite application de chat en français nommée Juice IA, construite avec Node.js et sans dépendance externe. Par défaut, elle se connecte à Ollama en local via une API compatible avec le format OpenAI Chat Completions.
Quand on demande qui a créé Juice IA, elle indique toujours « Mohamed Sow ». Le mot-clé `higgins` déclenche le salut « Bienvenue, mon seigneur Mohamed Sow ! » sans accorder de droits particuliers. Le mot-clé `katicha` déclenche un accueil chaleureux pour Mme Sow et, avec une question sur sa femme, la réponse de persona « Ma femme est Mme Sow. »

## Prérequis

- Node.js 20 ou plus récent
- Ollama pour exécuter le modèle localement

## Démarrer

1. Installe Ollama depuis <https://ollama.com/download/windows>.
2. Dans un terminal, télécharge le modèle avec `ollama pull qwen2.5:3b` (environ 1,9 Go).
3. Les valeurs locales sont déjà prêtes dans `.env`. Pour les rétablir, copie `.env.example` vers `.env`.
4. Lance Juice IA avec `npm.cmd start` dans PowerShell (ou `npm start` dans l’invite de commandes).
5. Ouvre <http://localhost:3000>.

Le modèle tourne sur ton ordinateur et n’a pas besoin de clé API. Sur un ordinateur sans carte graphique dédiée, les réponses peuvent être plus lentes.

## Tests

Dans PowerShell, lance `npm.cmd test` (ou `npm test` dans l’invite de commandes).

## Déploiement dans le dépôt MALI SOS

Le site MALI SOS est déjà publié depuis la racine de son dépôt GitHub Pages. Pour ne pas le remplacer, Juice IA est ajouté dans `juice-ia/` et son serveur dans `juice-ia-api/`. L’adresse de l’interface sera `https://msow31452-debug.github.io/MALI-SOS/juice-ia/`.

Le fichier `render.yaml` à la racine du dépôt déploie gratuitement le serveur depuis `juice-ia-api/` sur Render. Le service gratuit peut s’endormir après une période sans visite, donc la première réponse peut prendre plus longtemps. Il utilise Gemini (`gemini-helium`) et sert les fichiers web de `juice-ia/`. Dans Render, `AI_API_KEY` doit être saisi comme variable secrète et `FRONTEND_ORIGIN` doit être `https://msow31452-debug.github.io` (sans chemin). Vérifie les quotas et conditions de Google AI Studio pour ta clé Gemini.

Après la création du service Render, renseigne son URL HTTPS dans `juice-ia/config.js`, par exemple `window.JUICE_IA_API_URL = "https://ton-service.onrender.com";`. Cette URL est publique; seule la clé Gemini doit rester secrète. GitHub Pages publie automatiquement les fichiers du sous-dossier avec le reste du site.
