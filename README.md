<p align="center">
  <img src="docs/assets/logo.png" alt="Career OS" height="72">
</p>

<p align="center"><a href="https://get-career-os.vercel.app">get-career-os.vercel.app</a></p>

Système personnel de pilotage de candidatures : emplois, stages, alternances, VIE, masters/formations, thèses.
Capturer une opportunité en quelques secondes (coller un texte, une URL, un fichier, un email), la faire analyser
par Claude **sans jamais inventer d'information**, la vérifier, puis la suivre jusqu'à la décision : statuts,
relances automatiques, entretiens, documents envoyés (version exacte), contacts, deadlines, statistiques.

Mono-utilisateur, local, vos données restent chez vous (PostgreSQL + dossiers sur votre disque).

- Stack : Next.js 16 · React 19 · Tailwind v4 · shadcn/ui · PostgreSQL 17 (Drizzle) · Docker Compose
- Direction artistique : reprise du design system open source **Sparkle** de Dust (licence MIT, voir
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)) — police Geist, gris chauds, accent bleu, clair et sombre
- IA : Claude via Claude Code (votre abonnement), l'API Anthropic, un endpoint compatible OpenAI, ou aucune
- Architecture et choix détaillés : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

---

## Installer

### Sur Windows, depuis le Microsoft Store

**[Career OS sur le Microsoft Store](https://apps.microsoft.com/detail/9NCQ7PFQVM2Q)** : « Obtenir », puis ouvrir
Career OS depuis le menu Démarrer. Le Store le met à jour tout seul. Lanceur sans console, dossier de l'app en lecture
seule, documents, réglages et sauvegardes dans `%USERPROFILE%\CareerOS`, base dans `%USERPROFILE%\.careeros` (les deux
sur l'ordinateur, hors de Documents et de OneDrive), arrêt automatique après la fermeture du dernier onglet. Claude Code n'est pas
inclus : un bouton de l'app l'installe (`winget`) si l'assistant est voulu. Fiche et réponses pour la certification :
[docs/store](docs/store/README.md).

En ligne de commande : `winget install --id 9NCQ7PFQVM2Q --source msstore`.

### Sur Windows, en une commande (sans le Store)

Dans le Terminal (clic droit sur Démarrer → Terminal) :

```powershell
irm https://get-career-os.vercel.app/install.ps1 | iex
```

Le script ([site/install.ps1](site/install.ps1)) télécharge Node.js (nodejs.org) et la version compilée de Career OS
(dernière release GitHub, construite par [.github/workflows/release-windows.yml](.github/workflows/release-windows.yml)),
vérifie leurs empreintes, installe Claude Code (npm) pour l'assistant, crée `%USERPROFILE%\CareerOS` (tes fichiers) et
`%USERPROFILE%\.careeros` (la base), les raccourcis et l'entrée de désinstallation, puis ouvre l'app. L'application va
dans `%LOCALAPPDATA%\CareerOS`, sans droits administrateur.
L'assistant s'active au premier lancement ou dans Paramètres → Assistant IA : Claude ou ChatGPT (abonnement ou clé),
Ollama (gratuit, sur l'ordinateur) ou un service compatible, en un ou deux clics. Relancer la commande
met à jour. Le même workflow fabrique aussi le paquet MSIX du Microsoft Store.

### Avec Claude Code (Mac, Linux, ou pour tout régler avec Claude)

Le plus simple : dans [Claude Code](https://claude.com/claude-code) (onglet Code de l'application Claude, ou `claude`
dans un terminal), ouvert sur n'importe quel dossier, écrivez :

> Installe Career OS pour moi : https://github.com/Miche1-Pierre/career-os

Ou, si vous avez déjà le projet : `git clone https://github.com/Miche1-Pierre/career-os.git` (ou le ZIP), puis
`cd career-os`, `claude`, et dites **« installe Career OS »**.

> **Claude Code :** pour installer Career OS, récupérez ce dépôt s'il n'est pas déjà sur le disque, puis suivez
> [`.claude/skills/career-setup/SKILL.md`](.claude/skills/career-setup/SKILL.md) depuis la racine du dépôt.

Claude suit la procédure [`career-setup`](.claude/skills/career-setup/SKILL.md) :
- il vous demande votre nom, votre e-mail, ce que vous cherchez et où ranger vos données ;
- il crée les dossiers et la configuration, construit et lance l'application ;
- il remplit votre profil à partir de votre CV ;
- il crée un raccourci sur le bureau (Windows).

Sans Docker par défaut : la base de données est un dossier sur votre disque.

### À la main

**Sans Docker** (Node 22 ou plus) :
1. Copiez `.env.example` en `.env`.
2. Renseignez la section « Local » : `CAREER_OS_DB_DIR`, `DATABASE_URL`, `DOCUMENTS_ROOT`…
3. Lancez :

```bash
npm ci
npm run build:local   # une fois, puis après chaque mise à jour
npm run local         # démarre la base locale puis l'application
```

La base est PostgreSQL compilé en WebAssembly ([PGlite](https://pglite.dev)), enregistrée dans `CAREER_OS_DB_DIR` et
servie sur `127.0.0.1:DB_PORT` : l'application s'y connecte comme à un PostgreSQL classique. Un seul processus tient
le dossier ; fermez la fenêtre (ou Ctrl+C) pour arrêter proprement. Windows : `scripts/career-os-local.ps1` lance tout
dans une fenêtre réduite et ouvre le navigateur.

**Avec Docker** ([Docker Desktop](https://www.docker.com/products/docker-desktop/)) :

```bash
docker compose up -d
```

| Commande | Effet |
|---|---|
| `docker compose up -d` | Démarre (ou redémarre) Career OS |
| `docker compose up -d --build` | Reconstruit l'image après une mise à jour du code |
| `docker compose logs -f app` | Journaux de l'application |
| `docker compose down` | Arrête tout : **les données sont conservées** (volume `postgres_data`) |
| `docker compose down -v` | ⚠️ Arrête **et supprime la base de données** |

Ouvrez **http://localhost:3000**. Les migrations s'appliquent seules à chaque démarrage. L'assistant d'accueil propose
de renseigner votre profil et, si vous le souhaitez, de charger des données de démonstration (supprimables en un clic :
*Paramètres → Données*). Par défaut l'app n'écoute que sur `127.0.0.1` : elle n'est pas accessible depuis le réseau.

### Où sont mes données ?

Tout ce qui vous concerne reste chez vous, hors du dossier du projet. Par défaut, dans `~/CareerOS` (Windows :
`%USERPROFILE%\CareerOS`, par exemple `C:\Users\lea\CareerOS`) :
- `documents/` : vos fichiers (CV, lettres, diplômes…) ;
- `data/app/` : réglages et fichiers de l'application ;
- `backups/` : une sauvegarde JSON complète chaque jour.

En mode local, la base est dans `~/.careeros/db` (Windows : `%USERPROFILE%\.careeros\db`). Rien n'est dans Documents :
OneDrive (« sauvegarde de Documents », réglage par défaut de nombreux PC Windows 11), iCloud ou Dropbox synchronisent
souvent ce dossier ; ils transforment les fichiers en copies « en ligne seulement », et un outil de synchronisation qui
verrouille ou fusionne les centaines de petits fichiers d'une base ouverte peut l'abîmer.

Les installations plus anciennes gardaient tout dans `Documents\CareerOS` (OneDrive compris) : au premier lancement de
la nouvelle version, Career OS déplace la base puis les fichiers, une fois, avant d'ouvrir la base. Chaque fichier est
copié et vérifié (taille et SHA-256) avant que l'ancien soit retiré ; si un fichier du même nom existe déjà avec un
autre contenu, ou si un fichier ne peut pas être lu (OneDrive pas encore téléchargé), rien n'est supprimé et l'ancien
dossier reste utilisé jusqu'au lancement suivant. Un `LISEZ-MOI.txt` dans l'ancien dossier dit où sont les fichiers, et
le chemin affiché des documents suit (calculé à la lecture, rien n'est réécrit dans la base). Pour une installation
faite à la main (`npm run local`), mettez les nouveaux chemins dans `.env` avec `CAREER_OS_DATA_DIR=<nouveau dossier>`
et `CAREER_OS_PREVIOUS_HOME=<ancien dossier>` : le démarrage suivant fait le même déplacement.

Changer d'ordinateur : *Paramètres → Données et sauvegardes → Sauvegarder maintenant*, copiez le dossier `CareerOS`
(clé USB, disque externe…) dans le dossier personnel du nouvel ordinateur, installez Career OS puis restaurez la
dernière sauvegarde : candidatures, documents et
conversations avec l'assistant reviennent (une conversation reprise sur le nouvel ordinateur repart d'une nouvelle
session Claude, ses messages restent affichés).

En Docker, la base vit dans le volume `postgres_data`. Mettre à jour le code ne touche jamais à ces dossiers.

---|---|
| `docker compose up -d` | Démarre (ou redémarre) Career OS |
| `docker compose up -d --build` | Reconstruit l'image après une mise à jour du code |
| `docker compose logs -f app` | Journaux de l'application |
| `docker compose down` | Arrête tout — **les données sont conservées** (volume `postgres_data`) |
| `docker compose down -v` | ⚠️ Arrête **et supprime la base de données** |

Par défaut l'app n'écoute que sur `127.0.0.1` : elle n'est pas accessible depuis le réseau.

---

## L'IA : deux façons de travailler avec Claude

### 1. Depuis une conversation Claude Code (recommandé, rien à configurer)

Ce dossier contient un serveur MCP (`.mcp.json` → `http://localhost:3000/api/mcp`), un `CLAUDE.md` et des
skills (`.claude/skills/`). Lancez Claude Code dans `C:\Candidature` (`claude`, puis `/mcp` pour vérifier que
`career-os` est connecté) et parlez-lui normalement :

- « Ajoute cette offre : *(texte collé, URL ou chemin d'un PDF)* »
- « Traite mon inbox »
- « Qu'est-ce que je dois faire aujourd'hui ? »
- « J'ai postulé chez Doctolib aujourd'hui » · « Relance Roche, rédige le mail »
- « Voici l'email reçu de Siemens : … » → Claude propose les mises à jour (statut, entretien, contact) et les applique
- « Ajoute un entretien technique avec Zefir mardi 14h » · « Prépare mon entretien chez Owkin »
- « Lis mon CV (`documents/CV/CV.pdf`) et remplis mon profil »
- « J'ai signé chez Acme, prépare mon installation » · « Ajoute cette coloc : *(lien)* » · « Compare les logements »

Claude extrait les informations avec leur **provenance** (citation exacte de la source, ou « déduit »), vérifie
les doublons, crée les fiches et vous donne leur lien. Il demande confirmation avant toute action irréversible et
n'envoie jamais d'email à votre place.

### 2. Dans l'application : la barre de chat

Une barre de chat est visible en bas de chaque page (`Ctrl+J`). Elle lance Claude Code avec **les mêmes outils que
le serveur MCP** + la recherche et la lecture web, sans shell ni accès aux fichiers. Elle connaît la page ouverte,
propose des suggestions selon l'écran, accepte les mentions `@` (une candidature, un logement, une entreprise…) et la
dictée en français (Chrome / Edge). Pour toute modification qu'on ne lui a pas explicitement demandée, Claude décrit
ce qu'il va faire et attend ton accord ; il n'envoie jamais de message lui-même. Les conversations sont conservées.

Modèle par défaut : `sonnet` (variable `CHAT_MODEL`). Il faut le fournisseur `claude-code` (options A ou B ci-dessous).
Avec le bridge, Claude Code joint l'app à l'adresse vue par ton navigateur ; `CHAT_MCP_URL` force une autre adresse.

### 3. Dans l'application : Quick Import, Inbox, analyse d'offre

Choisissez **une** option dans `.env`, puis `docker compose up -d`. Vérifiez dans *Settings → AI → Test*.

| Option | Configuration | Remarques |
|---|---|---|
| **A. Bridge hôte** (défaut) | Lancez `npm run bridge` (ou double-cliquez `scripts\start-bridge.cmd`) et laissez la fenêtre ouverte | Utilise votre Claude Code déjà connecté sur ce PC. `CLAUDE_BRIDGE_TOKEN` est déjà généré dans `.env`. Nécessite Node ≥ 20 sur le PC. |
| **B. Jeton dans le conteneur** | `claude setup-token` sur votre PC, collez le jeton dans `CLAUDE_CODE_OAUTH_TOKEN=` | Aucun process à laisser ouvert ; fonctionne aussi sur un VPS. |
| **C. API Anthropic** | `AI_PROVIDER=anthropic` + `ANTHROPIC_API_KEY=` | Facturation à l'usage (modèle par défaut `claude-opus-5-5`). |
| **D. Compatible OpenAI** | `AI_PROVIDER=openai` + `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` | OpenAI, Ollama, LM Studio… |
| **E. Aucune** | `AI_PROVIDER=none` | Tout reste utilisable ; les captures attendent dans l'Inbox que Claude Code (MCP) les traite. |

Réglages communs : `AI_MODEL` (`opus`, `sonnet`… pour Claude Code ; identifiant complet pour l'API),
`AI_EFFORT`, `AI_OUTPUT_LANGUAGE=fr`. Les clés ne quittent jamais le serveur (jamais envoyées au navigateur).

Ce qui est déterministe reste déterministe : dates, relances, jours ouvrés et fériés, doublons, checklists,
statistiques sont calculés par du code testé, sans IA.

---

## Au quotidien

| Raccourci | Action |
|---|---|
| `Ctrl+K` | Palette de commandes et recherche globale (aussi : question en langage naturel à l'IA) |
| `N` | Nouvelle opportunité |
| `I` | Quick Import (coller / URL / fichier) |
| `/` | Rechercher |
| `T` | Aller à *Today* |
| `?` | Liste des raccourcis |

- **Today** : relances dues, entretiens, deadlines, documents manquants, candidatures sans réponse.
- **Relances** : planifiées automatiquement à la candidature (ex. candidature le 29/09 + 7 jours → 06/10),
  intervalle par type, jours ouvrés et fériés français optionnels (*Settings → Follow-ups*).
- **Kanban** (glisser-déposer), liste filtrable avec vues enregistrées, calendrier (export ICS), tâches, statistiques.
- **Installation** (*Moves*) : après une offre, un projet par destination avec logement (annonces, coût total détaillé,
  trajet à pied calculé, critères bloquants, brouillon de premier message, visites dans le calendrier, export Excel)
  et budget (épargne mensuelle par logement, chèques-repas fléchés sur l'alimentation, coûts avant l'arrivée).

## Documents

Rangez vos CV, lettres, relevés… dans `documents/` (ou le dossier défini par `DOCUMENTS_DIR`). Le navigateur ne
peut pas lire vos fichiers locaux, et l'app ne contourne pas cette protection : le dossier est **monté** dans le
conteneur. *Documents → Scan folder* détecte les nouveaux fichiers et ceux modifiés depuis la dernière version.
Chaque version est **copiée** dans `data/snapshots` (empreinte SHA-256) : la version exacte envoyée à chaque
candidature reste consultable même si vous modifiez ou supprimez le fichier d'origine.

## Sauvegardes et restauration

- **Automatique** : une sauvegarde JSON par jour dans `backups/` (14 conservées — `AUTO_BACKUP_HOURS`, `AUTO_BACKUP_KEEP`).
- **Depuis l'app** (*Settings → Data*) : export JSON complet, ZIP (JSON + CSV + fichiers), CSV par table ; import
  (fusion ou remplacement) ; restauration d'une sauvegarde (une sauvegarde de sécurité est faite avant).
- **Dump PostgreSQL natif** :

  ```bash
  docker compose run --rm backup
  ```

  ou `scripts\backup.ps1` (Windows) / `scripts/backup.sh`. Restauration : `scripts\restore.ps1 backups\<fichier>.dump`
  (remplace la base actuelle, demande confirmation).
- Pensez à inclure `documents/`, `data/app/` et `backups/` dans votre sauvegarde habituelle (disque externe, service
  de sauvegarde…). Pas le dossier de la base (`~/.careeros/db`) : synchronisé pendant qu'elle tourne, il peut s'abîmer ; les
  sauvegardes de `backups/` suffisent à la retrouver.

## Déploiement sur un VPS (HTTPS)

Overlay de production avec Caddy (certificat Let's Encrypt automatique) et jeton d'accès obligatoire :
voir [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## API

- REST : `http://localhost:3000/api/v1/*` (ex. `GET /api/v1/today`, `POST /api/v1/capture`, `GET /api/v1/export?format=json`),
  réponses `{ data }` / `{ error }`. Base pour une future extension navigateur ou une CLI.
- MCP : `http://localhost:3000/api/mcp` (Streamable HTTP, 39 outils).
- Calendrier : `http://localhost:3000/api/v1/calendar.ics` (photo à importer dans un agenda) ; autres agendas affichés
  dans Career OS : `GET/POST /api/v1/calendars` (l’adresse d’un agenda n’est jamais renvoyée).
- Si `APP_ACCESS_TOKEN` est défini, les clients envoient `Authorization: Bearer <jeton>` ; pour Claude Code, ajoutez
  `"headers": { "Authorization": "Bearer <jeton>" }` au serveur `career-os` de `.mcp.json`.

---

## Développement

```bash
npm install
docker compose up -d db      # PostgreSQL seul, sur localhost:5433
npm run db:migrate
npm run dev                  # http://localhost:3000 (arrêtez le conteneur app avant : même port)
```

| Commande | |
|---|---|
| `npm test` | Tests Vitest : dates/fuseaux/jours ouvrés, relances, doublons, extraction IA (fixtures), intégration base de données (PGlite en mémoire), import/export, MCP, API |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript |
| `npm run db:generate` | Nouvelle migration Drizzle après modification de `src/server/db/schema.ts` |
| `npm run db:studio` | Drizzle Studio |

Organisation du code :

```
src/app/            pages (App Router), Server Actions, routes API (v1, mcp, files, health)
src/components/     UI (shadcn/ui dans components/ui)
src/lib/            logique pure partagée : dates, relances, doublons, schémas Zod, réglages
src/server/services couche métier unique (utilisée par l'UI, l'API REST et le serveur MCP)
src/server/ai       fournisseurs IA, prompts versionnés, vérification anti-hallucination
src/server/capture  extraction texte/URL (JSON-LD)/PDF/DOCX/email, fetch anti-SSRF
src/server/mcp      serveur MCP et outils
bridge/             bridge hôte Claude Code (option A)
drizzle/            migrations SQL
tests/              tests Vitest
```

## Licence

[MIT](LICENSE). Les éléments repris de tiers et leurs licences sont listés dans
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
