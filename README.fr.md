<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
    <img src="docs/assets/banner-light.png" alt="Career OS : toute ta recherche au même endroit" width="100%">
  </picture>
</p>

<p align="center">
  Une app gratuite qui réunit ta recherche d'emploi, de stage ou de master au même endroit, sur ton ordinateur.
</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9NCQ7PFQVM2Q"><img alt="Sur le Microsoft Store" src="https://img.shields.io/badge/Microsoft_Store-gratuit-1D43C4?style=flat"></a>
  <a href="https://github.com/Miche1-Pierre/career-os/releases/latest"><img alt="Dernière version" src="https://img.shields.io/github/v/release/Miche1-Pierre/career-os?style=flat&color=1D43C4&label=version"></a>
  <a href="LICENSE"><img alt="Licence MIT" src="https://img.shields.io/badge/licence-MIT-1D43C4?style=flat"></a>
</p>

<p align="center">
  <a href="https://get-career-os.vercel.app">Site</a> ·
  <a href="docs/README.md">Documentation (en anglais)</a> ·
  <a href="README.md">English version</a>
</p>

---

## Ce que fait Career OS

J'ai fait Career OS pour ma propre recherche d'emploi. Il réunit tout au même endroit :

- **Tes candidatures sur un tableau**, par étape : emplois, stages, alternances, VIE, formations et thèses, chacun
  avec ses propres étapes. Glisse une carte pour la faire avancer ; chaque changement est gardé dans l'historique.
- **Une page « Aujourd'hui »** qui te dit qui relancer, quoi préparer et quelles dates arrivent. Les dates de relance
  sont calculées pour toi ; c'est toujours toi qui envoies le message.
- **« À trier »** : colle une annonce, un lien ou un e-mail, vérifie ce qui a été compris, puis range-le en
  candidature, logement, démarche, contact ou entreprise.
- **Tes documents**, avec un aperçu, et la version exacte du CV envoyé à chaque candidature. Un éditeur de CV pour
  mettre en page plusieurs versions et les exporter en PDF.
- **Un seul calendrier** pour les entretiens, les dates limites et les visites, que tu peux ajouter à Google Agenda,
  Outlook ou Calendrier d'Apple. Sans compte.
- **Ton installation, une fois l'offre reçue** : compare les logements (loyer, charges, trajet, ce qu'il te reste
  chaque mois), vois-les sur une carte et suis les démarches étape par étape, avec les liens officiels.
- **En français et en anglais**, avec de quoi lire plus facilement : couleur d'accent, police plus lisible ou adaptée
  à la dyslexie, texte plus grand, contraste élevé.

<table>
  <tr>
    <td><img src="docs/store/images/02-today.png" alt="La page Aujourd'hui : les relances à faire, les entretiens et les dates limites à venir" width="400"></td>
    <td><img src="docs/store/images/03-board.png" alt="Le tableau des candidatures, une colonne par étape" width="400"></td>
  </tr>
  <tr>
    <td align="center"><sub>Aujourd'hui : ce qui demande ton attention</sub></td>
    <td align="center"><sub>Les candidatures, une colonne par étape</sub></td>
  </tr>
  <tr>
    <td><img src="docs/store/images/01-home.png" alt="L'accueil et sa zone de discussion" width="400"></td>
    <td><img src="docs/store/images/09-move-map.png" alt="Les logements d'une installation sur une carte, avec le lieu de travail et les lieux importants" width="400"></td>
  </tr>
  <tr>
    <td align="center"><sub>L'accueil, avec l'assistant facultatif</sub></td>
    <td align="center"><sub>Une installation : les logements sur la carte</sub></td>
  </tr>
</table>

<sub>Les captures montrent les données d'exemple fournies avec l'app (en anglais).</sub>

## L'installer

### Sur Windows : le Microsoft Store

**[Career OS sur le Microsoft Store](https://apps.microsoft.com/detail/9NCQ7PFQVM2Q)** : clique sur « Obtenir », puis
ouvre Career OS depuis le menu Démarrer. Le Store le met à jour tout seul. Windows 10 (version 2004) ou plus récent,
64 bits.

En ligne de commande : `winget install --id 9NCQ7PFQVM2Q --source msstore`

> [!NOTE]
> Career OS s'ouvre dans ton navigateur habituel, mais rien n'est en ligne : il tourne seulement sur ton ordinateur.
> Il s'arrête tout seul 10 minutes après la fermeture de son dernier onglet ; rouvre-le depuis le menu Démarrer.

### Autres façons

| Où | Comment |
|---|---|
| Windows, sans le Store | Dans le Terminal : `irm https://get-career-os.vercel.app/install.ps1 \| iex` (sans droits administrateur ; [ce que fait le script](site/install.ps1)) |
| macOS, Linux, ou Windows depuis le code | Node.js 22 ou plus, puis `npm ci`, `npm run build:local`, `npm run local` (avec un `.env` avant) |
| Docker | `docker compose up -d`, puis ouvre http://localhost:3000 |

Pas à pas (en anglais) : [Getting started](docs/guide/getting-started.md) et
[Running from source](docs/developers/local-development.md).

Tu peux aussi le demander à [Claude Code](https://claude.com/claude-code) : ouvre-le dans n'importe quel dossier et
écris « Installe Career OS pour moi : https://github.com/Miche1-Pierre/career-os ».

> **Claude Code :** pour installer Career OS, récupère ce dépôt s'il n'est pas déjà sur le disque, puis suis
> [`.claude/skills/career-setup/SKILL.md`](.claude/skills/career-setup/SKILL.md) depuis la racine du dépôt.

## Tes données

- Tout reste sur ton ordinateur. Pas de compte, pas de publicité, pas de pistage.
- Sur Windows, tes documents, réglages et sauvegardes sont dans `%USERPROFILE%\CareerOS`, et la base dans
  `%USERPROFILE%\.careeros`. Les deux hors de Documents, que OneDrive synchronise souvent (une base synchronisée peut
  s'abîmer).
- Une sauvegarde est faite chaque jour. Tu peux tout exporter quand tu veux, et désinstaller l'app ne supprime rien.
- Career OS ne va en ligne que pour ce que tu utilises : l'assistant que tu choisis, la carte et la recherche de lieux
  (OpenStreetMap), les logos des entreprises, les taux de change, les recherches d'offres, et les pages web ou
  agendas que tu ajoutes.

Plus de détails (en anglais) : [Your data and backups](docs/guide/data-and-backups.md).

## L'assistant (facultatif)

Tout ce qui précède marche sans lui. Si tu en veux un, choisis-le dans **Paramètres → Assistant IA** : Claude,
ChatGPT, Ollama (gratuit, sur ton ordinateur) ou un autre service compatible. Abonnements et clés sont indépendants de
Career OS.

- Il lit une annonce ou un e-mail et remplit la fiche en citant le texte utilisé. Chaque citation est vérifiée dans la
  source ; ce qui n'y est pas est marqué comme déduit, et rien n'est enregistré avant ta confirmation.
- Il peut chercher des offres ou des logements, comparer une offre à ton profil, préparer un entretien ou rédiger une
  relance. La comparaison décrit ; elle ne te dit jamais s'il faut postuler.
- Il n'envoie jamais rien à ta place, et demande avant de modifier ce que tu ne lui as pas demandé.
- Ses réponses peuvent contenir des erreurs : chacune a un lien « Signaler ».

Plus de détails (en anglais) : [The assistant](docs/guide/assistant.md).

## Documentation

La documentation est en anglais ; elle commence à [docs/README.md](docs/README.md).

| Utiliser Career OS | Construire sur Career OS |
|---|---|
| [Premiers pas](docs/guide/getting-started.md) | [Vue d'ensemble du code](docs/developers/overview.md) |
| [Le tour des fonctionnalités](docs/guide/features.md) | [Lancer depuis le code](docs/developers/local-development.md) |
| [L'assistant](docs/guide/assistant.md) | [Serveur MCP et API REST](docs/developers/mcp-and-api.md) |
| [Tes données et les sauvegardes](docs/guide/data-and-backups.md) | [Fournisseurs d'IA](docs/developers/ai-providers.md) |
| [Questions et dépannage](docs/guide/faq.md) | [Paquets et versions](docs/developers/packaging-and-releases.md) |

## Construire dessus

Les écrans, une API REST (`/api/v1`) et un serveur MCP (`/api/mcp`) passent tous par la même couche métier : un script
ou un assistant peut faire ce que tu fais dans l'app. Le serveur MCP a les mêmes outils que l'assistant intégré. Pour
y brancher Claude Code pendant que Career OS tourne :

```bash
claude mcp add --transport http career-os http://localhost:3300/api/mcp
```

L'app du Store écoute en général sur le port 3300 ; les adresses exactes sont dans **Paramètres → Données et
sauvegardes → Options avancées**. Le reste : [MCP server and REST API](docs/developers/mcp-and-api.md) et
[Architecture](docs/ARCHITECTURE.md).

## Ton avis

Career OS est un petit projet que je fais vivre sur mon temps libre. Si tu l'essaies :

- un bug, une idée ? [Ouvre une issue](https://github.com/Miche1-Pierre/career-os/issues) ;
- il t'est utile ? Une ⭐ sur GitHub ou un avis sur le
  [Microsoft Store](https://apps.microsoft.com/detail/9NCQ7PFQVM2Q) aide d'autres personnes à le trouver.

Je continuerai à l'améliorer tant qu'il sert. Les contributions sont bienvenues : voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). L'apparence reprend le design system open source [Sparkle](https://github.com/dust-tt/dust/tree/main/sparkle)
de Dust (MIT) ; Career OS n'est pas affilié à Dust. Les éléments tiers et leurs licences :
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Claude est une marque d'Anthropic. ChatGPT est une marque d'OpenAI.
