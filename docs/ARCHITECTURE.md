# Career OS — Architecture

> Système personnel de pilotage de carrière : capturer n'importe quelle opportunité en quelques secondes,
> puis la piloter jusqu'à la décision finale. Mono-utilisateur, local-first, Docker.

## 1. Analyse du cahier des charges

Le cœur du produit n'est pas le CRUD mais la **boucle quotidienne** :

```
CAPTURE (coller / URL / fichier / conversation Claude)
   → INBOX (brut, jamais perdu)
   → ANALYSE (IA optionnelle, traçable, jamais inventée)
   → REVUE (l'utilisateur valide avant création)
   → STRUCTURE (Opportunity + Organisation + Contacts + Checklist)
   → SUIVI (statuts, relances, entretiens, deadlines, documents)
   → DÉCISION (Offer / Accepted / Rejected / Closed)
```

Trois principes structurent toutes les décisions :

1. **Déterministe d'abord.** Dates, relances, jours ouvrés, doublons, checklists, statistiques : du code testé, jamais de LLM.
2. **L'IA propose, l'utilisateur dispose.** Chaque donnée extraite porte une provenance (`EXTRACTED` / `INFERRED` / `USER_ENTERED` / `UNKNOWN`) avec citation de la source, vérifiée automatiquement contre le texte original.
3. **Rien ne se perd.** Captures brutes conservées, versions de documents figées (snapshot par empreinte SHA-256), historique d'audit, corbeille, export JSON versionné, sauvegardes automatiques.

## 2. Architecture technique

```
                ┌──────────────── Navigateur (desktop / mobile) ────────────────┐
                │  Next.js App Router · React 19 · Tailwind v4 · shadcn/ui     │
                │  Command palette (Ctrl+K) · raccourcis · dnd-kit (Kanban)     │
                └───────────────┬───────────────────────────────────────────────┘
                                │ Server Components (lecture) + Server Actions (écriture)
┌───────────────────────────────▼───────────────────────────────────────────────────┐
│ Conteneur app (Next.js 16, Node 24)                                                │
│                                                                                    │
│  /api/v1/*  REST (CLI, extension navigateur, intégrations)                         │
│  /api/mcp   Serveur MCP (Streamable HTTP) → Claude Code pilote Career OS            │
│  /api/files Documents (bibliothèque montée + snapshots)                            │
│                                                                                    │
│  src/server/services  ← UNIQUE couche métier (UI, REST et MCP l'appellent)         │
│  src/server/ai        ← AIProvider : claude-code | anthropic | openai | none       │
│  src/server/capture   ← texte / URL (+JSON-LD) / PDF / DOCX / email                │
│  background           ← file d'analyse IA, règles, sauvegardes automatiques        │
└──────────┬─────────────────────────────┬───────────────────────────┬──────────────┘
           │                             │                           │
   PostgreSQL 17 (volume          ./documents (bind)          ./data, ./backups (bind)
   postgres_data)                 bibliothèque CV/lettres     snapshots, uploads, sauvegardes
```

| Choix | Pourquoi |
|---|---|
| **Next.js 16 full-stack** (un seul conteneur applicatif) | Un process, une base de code, pas de CORS ni de séparation front/back artificielle. L'API REST existe quand même pour les clients externes. |
| **Drizzle ORM** (plutôt que Prisma) | Schéma TypeScript, SQL explicite, aucun moteur binaire ni génération de client : image Docker simple, migrations appliquées au démarrage par un script de 1 fichier. |
| **PostgreSQL 17** | Source de vérité, JSONB pour les données spécifiques par type, tableaux pour les tags. |
| **Server Actions + services** | Écritures typées, validées par Zod côté serveur ; les mêmes services servent l'UI, l'API REST et le serveur MCP. |
| **MCP intégré à l'app** | Claude Code (dans ce dossier) se connecte à `http://localhost:3000/api/mcp` via `.mcp.json` : aucune dépendance côté hôte. |
| **Pas d'auth par défaut** | Outil personnel : écoute uniquement sur `127.0.0.1`, protection DNS-rebinding/CSRF (Host + Origin). Un jeton d'accès optionnel (`APP_ACCESS_TOKEN`) protège un déploiement VPS. |

## 3. Modèle de données

20 tables, séparation logique nette, sans sur-normalisation.

```
organizations (kind: COMPANY | INSTITUTION)          ← Company et Institution = même entité
   │ 1─n
   ├── contacts ──n─n── opportunities (via opportunity_contacts, rôle)
   │
opportunities  (type: JOB | FORMATION | INTERNSHIP | ALTERNANCE | VIE | PHD | PROGRAM | OTHER)
   ├── stage_id → pipeline_stages (pipeline JOB | EDUCATION, catégorie, couleur, ordre — personnalisables)
   ├── colonnes communes : titre, lieu, remote, URL, liens[], deadline, dates de candidature/relance,
   │   listes (missions, prérequis, compétences, technos, avantages, documents demandés), tags[], priorité, source
   ├── details JSONB (validé par Zod selon la famille : job ↔ salaire/contrat/séniorité,
   │   éducation ↔ niveau/rentrée/frais/langue/matières/débouchés)
   ├── provenance JSONB   { champ → { source, confiance, citation, vérifiée } }
   ├── analysis JSONB     (matching descriptif décomposable)
   ├── 1─n interviews     (type, date, participants, préparation, questions, feedback, résultat)
   ├── 1─n tasks          (checklist + tâches datées ; auto-complétion par règles)
   ├── 1─n timeline_events (statuts, communications, notes, relances… avec acteur USER/CLAUDE/AI/RULE)
   └── n─n document_versions (via opportunity_documents, rôle CV/lettre…) — version précise, figée
documents 1─n document_versions (chemin hôte, chemin relatif bibliothèque, SHA-256, snapshot)
inbox_items    (capture brute + résultat IA + méta : provider, modèle, prompt, durée)
audit_logs     (qui a changé quoi : champ, avant, après)
tags · settings (clé → JSONB) · saved_views · goals · notifications
moves (projet d'installation : destination, dates, lieu de travail géocodé, budget JSONB)
   └── 1─n housing_listings (loyer/charges/garantie, bail, meublé, contacts, statut, visite, historique)
```

La logique de relocalisation (coût total, trajet, compatibilité, épargne, brouillon de message) est pure et testée
dans `src/lib/relocation.ts`. Géocodage OpenStreetMap Nominatim (best effort, 1 req/s, cache, `GEOCODING=off`).
La carte « Tes lieux » du tableau de bord (`src/lib/map-places.ts`, `src/server/services/map-places.ts`) regroupe par
ville les candidatures envoyées et au-delà (Envoyée, Entretiens, Offre, Acceptée) et les installations ; les
coordonnées des villes sont cherchées en arrière-plan par la carte elle-même, quelques-unes à la fois, puis gardées
dans `settings` (clé `geoCities`, comme `fxRates`) : la page n'attend jamais le géocodage.

Décisions notables :

- **Dates « calendrier » en `date`** (deadline, relance, candidature) et non en timestamp : aucune dérive de fuseau.
  « Aujourd'hui » est calculé dans le fuseau de l'utilisateur (`Europe/Paris` par défaut).
- **Statuts = étapes de pipeline en base**, regroupées en 8 catégories stables (`BACKLOG`, `TO_APPLY`, `PREPARING`,
  `APPLIED`, `INTERVIEW`, `OFFER`, `WON`, `LOST`). Les règles métier et le Kanban s'appuient sur les catégories,
  l'utilisateur peut renommer/ajouter/réordonner les étapes librement. Dans l'interface, une catégorie s'appelle un
  « moment » de la candidature ; une étape peut avoir sa propre couleur (`pipeline_stages.color`, `src/lib/stage-colors.ts`).
- **Apparence par navigateur** (`src/lib/appearance.ts`) : thème, couleur d'accent, police, taille du texte, contraste
  élevé et animations réduites vivent dans `localStorage` (comme le thème) et deviennent des attributs `data-*` sur
  `<html>`, posés par un script en ligne avant le premier affichage. Les rampes d'accent (`src/app/accents.css`) sont
  générées par `scripts/gen-accent-css.ts` et leurs contrastes vérifiés par `tests/appearance.test.ts`.
- **Tags en `text[]`** + registre `tags` (couleurs) : filtres rapides (`&&`), export lisible, renommage transactionnel.
- **Soft delete** (`deleted_at`) + archive (`archived_at`) sur les entités importantes ; corbeille restaurable.

## 4. IA

```
AIProvider.generateStructured({ task, system, prompt, schema }) → { data, meta }
   ├── claude-code  : CLI Claude Code headless (`claude -p --json-schema --tools ""`)
   │                  • dans le conteneur (CLAUDE_CODE_OAUTH_TOKEN via `claude setup-token`)
   │                  • ou via le bridge hôte (bridge/claude-bridge.mjs, session Claude déjà connectée)
   ├── anthropic    : SDK officiel, sorties structurées (output_config.format), modèle claude-opus-5-5
   ├── openai       : tout endpoint compatible OpenAI (OpenAI, Ollama, LM Studio, Gemini…)
   └── none         : l'app reste 100 % utilisable ; les captures attendent dans l'Inbox
```

- **Prompts versionnés** (`capture_analysis_v1`, `matching_analysis_v1`, …) avec schéma JSON dérivé de Zod ; sortie
  toujours structurée, validée par Zod, jamais de parsing de texte libre.
- **Anti-hallucination** : tous les champs sont nullables (`null` = Unknown) ; chaque champ renseigné cite sa source ;
  le serveur vérifie que la citation existe réellement dans le texte, sinon le champ est rétrogradé en `INFERRED`.
- **Pré-extraction déterministe** : JSON-LD `JobPosting` des pages d'offres, métadonnées HTML, en-têtes d'email.
- **File d'analyse en arrière-plan** : capturer puis continuer à travailler ; l'item passe « Ready for review » dans l'Inbox.

### Chat intégré

`POST /api/chat` (`src/server/chat/chat.ts`) lance Claude Code en mode agent (`streamClaude` dans
`bridge/claude-runner.mjs`) : seuls les outils du serveur MCP de l'app (`mcp__career-os`) et WebSearch / WebFetch
sont autorisés, système de consignes en français, contexte de la page et mentions ajoutés au message. Les événements
(texte, outils, fin, erreur) sont renvoyés en NDJSON et affichés en direct par la barre de chat. Conversations dans
`chat_threads` / `chat_messages`, reprises avec `--resume` (session Claude Code). En conteneur avec jeton, Claude
appelle le MCP sur `127.0.0.1:3000` ; via le bridge hôte (`/v1/chat`), sur l'adresse du navigateur.

### Offre et contrat

L'offre d'une candidature vit dans `opportunities.details.offer` (`src/lib/offer.ts`) : conditions (net/brut, dates,
heures, lieu, chèques-repas, préavis…), checklist de relecture (12 points, statut OK / point d'attention / absent / non
applicable) et dernière analyse de contrat. Elle est gérée par `src/server/services/offers.ts`, à part des champs de
l'annonce : les outils `create_opportunity` / `update_opportunity` ne changent pas.

L'analyse de contrat (onglet Offre, bouton « Analyser le contrat ») lit le PDF joint, appelle l'IA (`contract_analysis_v1`,
Opus par défaut avec Claude Code) et vérifie chaque citation dans le texte : un terme dont la citation est introuvable
n'est pas repris dans l'offre, une clause défavorable non retrouvée est signalée. Les termes vérifiés remplissent les
champs vides de l'offre ; la checklist n'écrase jamais un point déjà jugé par l'utilisateur. Toujours descriptif.

« Créer le projet d'installation » reprend de l'offre les dates, le lieu de travail, le net mensuel et les chèques-repas
(× 20 jours) ; sur un projet existant, seuls les champs vides sont complétés. Aujourd'hui agrège les offres en cours, les
visites et les logements à contacter, avec une carte par installation (compte à rebours).

### Démarches

Chaque installation a ses démarches (`procedures` + `procedure_steps`, `src/server/services/procedures.ts`) : catégorie,
statut, échéance, lien officiel, sources, étapes à cocher (le statut suit les étapes), notes. Trois origines :
- **modèles versionnés** `src/lib/procedure-templates/*.json` (FR-GENERIC pour quitter la France, FR-BE, FR-CA, FR-US),
  chaque lien officiel vérifié, date `checkedAt` ; les délais (« dans les 8 jours ») deviennent des échéances à partir
  de la date d'arrivée ;
- **recherche Claude** (`procedures_research_v1`, recherche web autorisée pour cette seule tâche) pour n'importe quel
  pays : sources officielles uniquement, liens non https écartés, résultats marqués « à vérifier » jusqu'à relecture ;
- saisie à la main.
Les échéances ouvertes apparaissent dans Aujourd'hui. Export : `EXPORT_SCHEMA_VERSION` 4 (les exports plus anciens s'importent).

### Calendrier et autres agendas

Aucune connexion de compte (pas d'OAuth Google / Microsoft) : l'app tourne sur l'ordinateur de l'utilisateur, Google et
Outlook ne peuvent donc pas s'abonner à une adresse `localhost`.
- **Vers son agenda** : « Ajouter à mon agenda » télécharge `career-os-agenda.ics` (`src/lib/ics.ts`, une photo à
  réimporter pour mettre à jour) avec les étapes de Google, Outlook et Apple ; un entretien, une date limite ou une
  visite s'ajoute aussi en un clic par les pages publiques « créer un événement » de Google et d'Outlook, ou un petit
  fichier .ics (`src/lib/calendar-links.ts`, heures en UTC, journées entières avec fin exclusive).
- **Depuis ses agendas** : `calendar_sources` (adresse secrète iCal, lien ICS publié, `webcal://` changé en `https://`,
  ou fichier importé une fois) ; la dernière copie téléchargée est dans `calendar_source_cache` (hors export). Lecture
  par ical.js (`src/lib/ics-import.ts` : RRULE/EXDATE/RECURRENCE-ID, TZID IANA, noms Windows d'Outlook, VTIMEZONE,
  événements annulés), dépliée sur la plage affichée, dans le fuseau de l'utilisateur. Téléchargement borné (5 Mo,
  15 s, http(s), adresses publiques seulement) ; à l'ouverture du calendrier, une copie de plus de 30 minutes est
  retéléchargée, et un échec garde la dernière copie avec un message calme. L'adresse est un secret : jamais dans les
  journaux, jamais renvoyée au navigateur (seul son site), seulement dans le corps des requêtes.
- Afficher / masquer : catégories de Career OS dans le réglage `calendar.hiddenKinds`, agendas dans
  `calendar_sources.visible`. Export : `EXPORT_SCHEMA_VERSION` 7 (sources et fichiers importés, pas les copies).

### Moteur de découverte (recherches)

`src/server/services/discovery.ts` + `src/lib/discovery.ts`. Une recherche sauvegardée (`saved_searches`) porte sur des
offres (mots-clés dans le titre, exclusions, lieux, pays, entreprises suivies) ou des logements (installation, budget
total, meublé, types, dates). Chaque lancement (`research_runs`) garde un rapport : sources lues, sources bloquées et
pourquoi, suggestions, nombre de résultats et de nouveaux.
- **Connecteurs** (`src/server/discovery/connectors.ts`, API publiques sans clé) : pages carrières Greenhouse, Lever et
  Ashby par entreprise, Remotive, Arbeitnow ; Adzuna avec une clé gratuite (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`).
- **Agent Claude** (option par recherche, Sonnet, recherche web) : pages publiques uniquement, jamais de connexion ni de
  contournement d'anti-robot ; les sites refusés sont listés. Pour le logement, il lit le détail de l'annonce et sépare
  loyer, charges et garantie (citation du prix conservée dans la note).
- **Liens pré-remplis** pour les sites à ouvrir soi-même (LinkedIn, Indeed, Welcome to the Jungle, Immoweb…).
- Résultats : offres → Inbox (non analysées, aucun quota consommé) ; logements → annonces « Nouveau » de l'installation.
  Doublons écartés par URL canonique et par entreprise + titre + ville.
- Planification quotidienne ou hebdomadaire : la tâche de fond lance au plus une recherche à la fois.

### Sources fiables (par pays)

`src/lib/trusted-sources.ts` (règles pures), `src/server/services/trusted-sources.ts`, table `trusted_sources`, page
`/sources` (menu Préparer). Pour chaque pays (code ISO, `EU` = UE + EEE + Suisse, `INT` = partout), une liste courte
et ordonnée de sites : usage (emplois, stages et alternance, études et formations, logement, visas et démarches, autre),
nature (officiel, organisme reconnu, plateforme connue, autre), note, origine (`SEED` suggéré par Career OS, `USER`,
`ASSISTANT`). Limite douce de 12 par pays (message calme ; l'assistant ne peut pas la dépasser, 5 ajouts par jour au
plus), limite technique de 30.
- **Suggestions** : `src/lib/trusted-sources-seed.ts` (3 à 6 sites officiels par pays couvert par les démarches, adresses
  ouvertes le `TRUSTED_SEED_CHECKED_AT`). Ajoutées au premier accès (état dans `settings.trustedSources`), idempotentes ;
  une suggestion retirée garde sa ligne supprimée et ne revient jamais seule (bouton « Remettre » sur la page).
- **Utilisées d'abord** : recherches d'offres et de logement (bloc `TRUSTED SOURCES` dans la consigne de l'agent,
  résultats d'une source fiable placés en premier, nommés d'après elle et comptés dans le rapport, liens pré-remplis en
  tête), recherche de démarches (pays de destination, puis UE, puis France ; sources renommées), outils MCP
  `trusted_sources`, `source_add`, `list_sources` (champ `trusted`) et `procedures_list` (champ `trustedSources`).
- L'ancien réglage `customSources` (liste de textes) reste lisible ; ses adresses et domaines sont repris une fois
  (pays déduit de l'extension, sinon `INT`). Export : `EXPORT_SCHEMA_VERSION` 7 (un export v6 restauré garde les
  sources actuelles).

### CV structurés et kit de candidature

- **CV** (`src/lib/cv.ts`, `src/server/services/cv.ts`, page `/cv`) : entrées réutilisables par langue (`cv_entries`)
  et variantes (`cv_variants` : en-tête, sections ordonnées, entrées choisies, compétences, style). Le PDF vient d'un
  gabarit fixe (`src/server/cv/template.tsx`, @react-pdf/renderer, police Gelasio, équivalent libre de Georgia), sans
  IA : même contenu, même PDF ; ligatures désactivées pour que les ATS lisent le texte. Chaque export est une nouvelle
  version figée du document CV de la bibliothèque (jamais d'écrasement), éventuellement jointe à une candidature. IA en
  option : traduire une variante (nouvelle variante « à relire »), adapter l'accroche à une offre (proposition).
- **Messages** : modèles avec variables (`{{title}}`, `{{organization}}`, `{{contactFirstName}}`, `{{headline}}`,
  `{{applyUrl}}`…) pour l'envoi de candidature, LinkedIn, candidature spontanée, relances, remerciements ;
  « Personnaliser avec Claude » produit un brouillon à partir de l'offre, du profil et du CV.
- **Kit de candidature** (`details.kit`) : version du CV, lettre, canal, lien ; « J'ai postulé » joint les documents,
  note le canal et passe la candidature en Postulé (relances automatiques).

### Dictée

Le micro de la barre de chat enregistre (MediaRecorder, niveau affiché en direct), puis le navigateur rééchantillonne
en WAV 16 kHz mono et l'envoie à `POST /api/transcribe`. Le serveur transcrit en local avec Whisper
(`src/server/ai/transcribe.ts`, transformers.js sur onnxruntime-node) : l'audio ne quitte pas la machine. Le modèle
(`Xenova/whisper-small`, ≈ 250 Mo) est téléchargé une fois depuis le Hugging Face Hub dans `<data>/models`, au premier
enregistrement. Variables : `TRANSCRIBE=off`, `TRANSCRIBE_MODEL`, `TRANSCRIBE_LANGUAGE` (`french` par défaut, `auto`).

### Claude Code comme opérateur (« depuis une conversation ici »)

- `.mcp.json` enregistre le serveur MCP `career-os` → 50 outils (today, search, create_opportunity, set_status, offre/contrat, moves/logement/budget, démarches, recherches, CV,
  follow_up, add_interview, attach_document, inbox…, save_analysis…).
- `CLAUDE.md` + skills `.claude/skills/*` décrivent les workflows (importer, traiter l'Inbox, relances, préparation
  d'entretien, analyse). Claude extrait lui-même, avec provenance, et crée les objets via MCP — sans clé API.

## 5. Documents locaux

Le navigateur ne peut pas ouvrir `C:\...` pour des raisons de sécurité : on ne contourne rien.
Solution : **un dossier bibliothèque monté dans le conteneur** (`DOCUMENTS_DIR`, par défaut `C:\Candidature\documents`).

- Scan du dossier → proposition d'enregistrement (type deviné d'après le sous-dossier : `CV/`, `Cover Letters/`, `Academic/`…).
- Chaque version enregistre chemin hôte, chemin relatif, SHA-256, taille, date ; **le contenu est copié dans un
  snapshot adressé par empreinte** (`data/snapshots`) : modifier ou supprimer le fichier plus tard ne détruit jamais
  ce qui a été réellement envoyé.
- Détection des fichiers modifiés depuis la dernière version → « créer v4 ».
- Upload (glisser-déposer) possible, écrit dans la bibliothèque sans jamais écraser un fichier existant ; le fichier écrit
  est relu et comparé (taille + SHA-256) avant d'être enregistré.
- Zone de dépôt (accueil, profil) : fichiers ou dossier entier, un fichier à la fois (`POST /api/v1/documents/import`) ;
  type et nom devinés d'après le nom et les dossiers (`src/lib/document-guess.ts`), rangement dans le sous-dossier du
  type, même contenu déjà présent → « déjà présent », fichier identique déjà dans le dossier → simplement enregistré.
- Chemins externes (hors bibliothèque) acceptés comme simple référence (bouton « copier le chemin »).

## 6. Sécurité

Validation Zod serveur partout · requêtes paramétrées (Drizzle) · Markdown sans HTML brut · en-têtes de sécurité (CSP,
nosniff, frame-ancestors) · liste blanche d'hôtes (anti DNS-rebinding) et contrôle d'`Origin` sur les mutations ·
import d'URL protégé contre le SSRF (IP privées bloquées, redirections re-vérifiées, taille/timeout bornés) ·
uploads limités (taille, extensions, noms assainis, jamais d'écrasement) · anti path-traversal sur les fichiers ·
secrets uniquement en variables d'environnement, jamais envoyés au navigateur · CLI Claude lancé sans shell, sans outils,
dans un répertoire vide · HTTPS en production via Caddy.

## 7. Déploiement

- **Local** : `docker compose up -d` → http://localhost:3000 (port lié à 127.0.0.1). Migrations au démarrage.
- **VPS** : `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` → Caddy (HTTPS Let's Encrypt
  automatique) → app → PostgreSQL. `APP_ACCESS_TOKEN` obligatoire en production.
- **Sauvegardes** : JSON automatique quotidien (`./backups`, rotation), « Exporter pour Excel » (CSV), « Tout exporter »
  (ZIP avec les documents) et import depuis Paramètres → Données et sauvegardes (API et MCP sous « Options avancées »),
  `scripts/backup.(ps1|sh)` pour un `pg_dump` natif, restauration depuis l'UI ou `scripts/restore.*`.

## 8. Périmètre par phase

| Phase | Contenu | État |
|---|---|---|
| **1 — MVP** | Opportunités multi-types, statuts personnalisables, Today, Dashboard, liste filtrable + vues, Kanban, fiche complète, timeline, entretiens, relances (jours ouvrés + fériés FR), deadlines, checklist, documents & versions, contacts, entreprises, établissements, calendrier, tâches, recherche globale + palette, tags, notes Markdown, doublons, audit, corbeille, export/import, Docker | ✅ |
| **2 — Intelligence** | Quick Import (texte/URL/fichier), Inbox, extraction IA avec provenance vérifiée, revue avant création, emails → actions proposées, analyse/matching décomposable, serveur MCP + skills Claude Code, rappels intelligents | ✅ |
| **3 — Automatisation** | Moteur de règles (déclencheur → condition → action) configurable, notifications in-app (architecture multi-canaux), flux ICS calendrier, templates de relance | ✅ (règles intégrées) |
| **3+ — Futur** | Intégration Gmail/Outlook, extension navigateur (l'API `POST /api/v1/capture` est prête), notifications email/Telegram/Discord, sync Google Calendar bidirectionnelle | architecture prête |
| **4 — Power user** | CLI (`career …` sur l'API REST), carte géographique, PWA, LLM local (provider `openai` compatible Ollama) | partiel |

## 9. Risques techniques & parades

| Risque | Parade |
|---|---|
| Sites d'offres (LinkedIn) derrière login / anti-bot | Import URL « best effort » + message clair → coller le texte. JSON-LD exploité quand présent. |
| Hallucinations LLM | Tous champs nullables, provenance + citation vérifiée, revue obligatoire avant création. |
| Latence du CLI Claude (5–60 s) | Analyse asynchrone en file, l'Inbox reçoit le résultat ; l'UI n'est jamais bloquée. |
| Authentification Claude dans Docker | Deux voies : `claude setup-token` (jeton longue durée) ou bridge hôte ; troisième voie sans config : Claude Code + MCP. |
| Fuseaux horaires / dates | Dates calendrier en `date`, arithmétique pure sur `YYYY-MM-DD`, tests dédiés (week-ends, fériés, bissextiles). |
| Fichiers locaux inaccessibles au navigateur | Dossier monté + snapshots ; pas de hack. |
| Perte de données | Volume persistant, sauvegardes auto, export versionné (`schemaVersion`), soft delete. |

## 10. Points de décision (pris par défaut, réversibles)

- **UI en anglais** (comme les maquettes du cahier des charges), dates au format français, sorties IA générées en français (configurable).
- **Accueil = Today** (l'écran le plus utilisé) ; le Dashboard reste à un clic.
- **Modèle IA par défaut** : `claude-opus-5-5` (API) / alias `opus` (CLI Claude Code) — modifiable via `AI_MODEL`.
- **Données de démonstration** proposées à l'onboarding (jamais imposées), supprimables en un clic.
