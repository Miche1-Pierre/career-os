# Réponses pour la certification Microsoft

Les testeurs de Microsoft lisent l'anglais : les textes à coller sont en anglais.

## Notes pour la certification

Partner Center → Soumission → Options de soumission → **Notes pour la certification** (moins de 2 000 caractères, la limite conseillée par Microsoft) :

```text
No account or sign-in is needed. Career OS runs entirely on the user's PC.

CareerOS.exe (no window) starts a bundled Node.js server and a local database on 127.0.0.1 only (port 3300), then opens the app in the default browser. On the first launch of each version, a "Préparation de Career OS…" window shows for a few seconds while app.zip (inside the package, because MSIX refuses the [id] folder names the web pages use) is unpacked into the package's local storage. Nothing is downloaded. Documents, settings and backups go to %USERPROFILE%\CareerOS, the database to %USERPROFILE%\.careeros (both kept on uninstall). Files from earlier versions in Documents\CareerOS are moved there once, each one checked. The app stops about 10 minutes after its last browser tab is closed.

Test path:
1. Launch Career OS from the Start menu. The welcome opens in the browser, in the browser's language (English or French; switch at the top).
2. Enter a first name, click "Continue" twice, then "Skip this step", choose "With examples" and click "Open Career OS" to load sample data.
3. Browse "Today", "Applications", "To sort", "Documents", "Moves".

Optional AI assistant (disclosed in the description): Claude, ChatGPT, Ollama or another OpenAI-compatible service, chosen in Settings > AI assistant. Nothing is bundled. With a subscription, an "Install Claude Code" or "Install Codex" button opens Windows Package Manager (winget) in a visible console, where the user accepts the publisher's terms; with an API key, nothing is installed. Every other feature works without it; testing it is not required. Each answer has a "Report" link.
```

## Justification de `runFullTrust`

Partner Center → **Fonctionnalités restreintes** (demandé à la soumission) :

```text
Career OS is a desktop application packaged with its own Node.js runtime. At launch, CareerOS.exe starts Node.js child processes: a local web server and a local database listening on 127.0.0.1 only, which serve the app's interface in the user's browser. It reads and writes the user's documents, settings and backups in %USERPROFILE%\CareerOS and its database in %USERPROFILE%\.careeros (on its first launch, it moves the files that earlier versions kept in Documents\CareerOS to %USERPROFILE%\CareerOS), and can start the optional Claude Code or Codex command-line programs installed separately by the user. When the user clicks "Install Claude Code" or "Install Codex", it opens Windows Package Manager (winget install Anthropic.ClaudeCode or OpenAI.Codex) in a visible console. It needs no administrator rights, installs no service or driver, and sends no data to the developer. These are standard Win32 desktop behaviors that require running as a full-trust desktop application.
```

## Questionnaire d'âge (IARC)

Catégorie : **Application (pas un jeu)**, puis :

| Question (en substance) | Réponse |
|---|---|
| Violence, sexe, nudité, langage grossier, drogues, alcool, tabac, discriminations | Non |
| Jeux d'argent ou simulation de jeux d'argent | Non |
| Les utilisateurs peuvent-ils communiquer ou échanger du contenu entre eux ? | Non |
| L'app partage-t-elle la position de l'utilisateur avec d'autres ? | Non |
| Achats numériques dans l'app | Non |
| Accès non restreint à Internet (navigateur, moteur de recherche) | Non : l'app ouvre des liens et consulte des sites de recherche d'emploi et de logement, mais n'est pas un navigateur |
| Contenu généré par une IA | Oui : assistant facultatif (Claude, ChatGPT, Ollama ou un autre service, au choix), avec lien de signalement |

Si une question ne correspond pas exactement, réponds selon ce tableau ; la classification attendue est « 3+ / Tout public » ou proche.

## Déclarations du produit

Partner Center → Propriétés → **Déclarations du produit** :

- Utilise l'IA générative : **oui** (assistant facultatif, voir description).
- Peut être installé sur un autre lecteur : **oui**.
- Dépend de pilotes ou services Windows non Microsoft : **non**.
- Accessibilité testée : à ne cocher que si tu l'as vérifiée.

## Si Microsoft refuse

Copie-moi le rapport de certification. Points déjà traités, en cas de question des testeurs :

- **10.2.2 / 10.2.3** (code téléchargé, logiciel tiers) : l'app ne télécharge pas de code. Claude Code et Codex ne sont installés
  que sur clic de l'utilisateur, par winget, depuis le dépôt officiel, avec accord explicite aux conditions de l'éditeur.
- **10.2.4** (dépendance) : indiquée en tête de description.
- **10.5.1** (confidentialité) : https://get-career-os.vercel.app/confidentialite
- **10.8.3** (clé API, compte particulier) : l'assistant est facultatif, toutes les fonctions principales marchent sans.
- **11.16** (IA générative) : déclarée, signalée en description, lien « Signaler » sous chaque réponse.
