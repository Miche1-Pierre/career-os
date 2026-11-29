# Publier Career OS sur le Microsoft Store

Tout ce qui se prépare dans le dépôt est prêt : le paquet du Store (`.msix`) est fabriqué par GitHub à chaque mise à
jour de `main`, avec un lanceur sans fenêtre noire. La fiche, les images et les réponses aux questions de Microsoft
sont dans ce dossier. Il reste les étapes que seul le titulaire du compte peut faire.

| Fichier | Contenu |
|---|---|
| [`fiche.md`](fiche.md) | Textes de la fiche du Store en français, à copier-coller |
| [`fiche-en.md`](fiche-en.md) | Les mêmes textes en anglais, pour la fiche English |
| [`certification.md`](certification.md) | Notes pour les testeurs de Microsoft, justification `runFullTrust`, questionnaire d'âge, déclaration IA |
| [`images/`](images) | 10 captures en anglais (1920 × 1200, données d'exemple), les mêmes pour les deux fiches, et le logo 300 × 300 |
| [`images/`](images) (logos de la fiche) | Box art 1:1 `box-art-2160.png`, Poster art 2:3 `poster-art-1440x2160.png` (et `poster-art-en-1440x2160.png` pour la fiche anglaise), Super hero art 16:9 `hero-art-3840x2160.png` (sans le nom de l'app : obligatoire pour afficher la bande-annonce en haut de la fiche). Refaits par `node scripts/store-art.mjs` à partir de [`art/`](art) |
| [`trailer/`](trailer) | Bande-annonce en anglais : miniature (1920 × 1080) et sous-titres `career-os-trailer.en.vtt`, les mêmes pour les deux fiches. La vidéo (`career-os-trailer-1080p.mp4`, 44 s, 13 Mo, sans voix, musique douce) reste hors du dépôt : elle est envoyée directement dans Partner Center |
| Page de confidentialité | https://get-career-os.vercel.app/confidentialite |

Les captures du Store et du site (en anglais) se refont d'une commande, dans `C:\Candidature`, avec Edge ou Chrome déjà
installé (rien n'est téléchargé, tes vraies données ne sont jamais ouvertes : une copie de l'app avec des exemples tourne
à côté, puis s'efface) :

```powershell
node scripts/screens.mjs
```

Elle fabrique l'app, puis prend les 10 captures du Store (`images/`) et celles du site (`site/screens/`, les mêmes pour
les pages française et anglaise), et recale les zones de zoom du site. Options : `--only home,today`, `--no-build`.
Ensuite `node scripts/store-art.mjs` refait les visuels de la fiche et les aperçus des liens du site (`site/og.png`,
`site/en/og.png`) ; `node scripts/store-art.mjs og` ne refait que ces aperçus.

## 1. Ouvrir le compte développeur (gratuit pour un particulier)

1. Va sur **https://storedeveloper.microsoft.com** (c'est cette adresse qui donne l'inscription gratuite).
2. Choisis **Individual** (particulier), connecte-toi avec ton compte Microsoft personnel.
3. Vérification d'identité : pièce d'identité + selfie depuis ton téléphone. Accepte le contrat développeur.

Le nom d'éditeur affiché sera ton nom (compte particulier). Microsoft exige un compte entreprise si le nom d'éditeur
ressemble à une société : garde ton nom.

## 2. Réserver le nom

Partner Center → **Apps et jeux** → **Nouveau produit** → **Application MSIX ou PWA** → nom : **Career OS**.
La réservation tient 3 mois.

## 3. Me donner l'identité du produit

Partner Center → ton produit → **Gestion du produit** → **Identité du produit**. Copie-moi ces trois valeurs :

- `Package/Identity/Name` (ressemble à `12345TonNom.CareerOS`)
- `Package/Identity/Publisher` (commence par `CN=`)
- `Package/Properties/PublisherDisplayName`

Je les enregistre dans GitHub (variables du dépôt `MSIX_IDENTITY_NAME`, `MSIX_PUBLISHER`,
`MSIX_PUBLISHER_DISPLAY_NAME`) et je relance la fabrication. Le paquet `career-os-store-x64.msix` apparaît alors dans la
[dernière version](https://github.com/Miche1-Pierre/career-os/releases/latest). Sans ces valeurs, GitHub fabrique un
paquet de test que le Store refuse.

## 4. Remplir la soumission

Partner Center → ton produit → **Démarrer la soumission** :

| Section | Quoi mettre |
|---|---|
| Tarification et disponibilité | Gratuit. Marchés : tous (la fiche existe en français et en anglais). |
| Propriétés | Catégorie **Productivité**. Politique de confidentialité : `https://get-career-os.vercel.app/confidentialite`. Site web : `https://get-career-os.vercel.app`. Contact support : `https://github.com/Miche1-Pierre/career-os/issues`. Déclarations : voir `certification.md`. |
| Classifications par âge | Questionnaire IARC : réponses dans `certification.md`. |
| Paquets | Glisse `career-os-store-x64.msix` (téléchargé depuis la dernière version GitHub). |
| Fiche du Store (Français) | Textes de `fiche.md`, captures et logo de `images/`. |
| Fiche du Store (English) | Textes de `fiche-en.md`, mêmes captures et logo que la fiche française (voir « Ajouter la fiche en anglais » plus bas). |
| Options de soumission → Notes pour la certification | Texte de `certification.md`. |
| Fonctionnalités restreintes (`runFullTrust`) | Justification dans `certification.md`. |

Puis **Soumettre à la certification**. Microsoft répond en 3 jours ouvrés au plus. S'il refuse, envoie-moi le
rapport : je corrige et GitHub refait le paquet.

## 5. Les versions suivantes

Chaque fusion dans `main` qui touche l'app refabrique le paquet avec un numéro plus élevé (`0.1.<n° de fabrication>.0`,
comme le Store l'exige). Pour publier une mise à jour :

1. Télécharge `career-os-store-x64.msix` depuis la [dernière version](https://github.com/Miche1-Pierre/career-os/releases/latest).
2. Partner Center → Career OS → **Mettre à jour** (une nouvelle soumission reprend tout de la précédente).
3. **Paquets** : glisse le nouveau `.msix`, supprime l'ancien de la liste, enregistre.
4. **Fiche du Store (Français)** : colle les « Nouveautés de cette version » de [`fiche.md`](fiche.md), et recolle la
   description si elle a changé. Enregistre.
5. **Fiche du Store (English)** : pareil avec [`fiche-en.md`](fiche-en.md).
6. **Options de soumission** : recolle les notes pour la certification et la justification `runFullTrust` de
   [`certification.md`](certification.md) si elles ont changé.
7. **Soumettre au Store**. Le Store met ensuite Career OS à jour tout seul chez les utilisateurs (ou tout de suite :
   Microsoft Store → Bibliothèque → Obtenir les mises à jour).

### Ajouter la fiche en anglais (une fois, avec la mise à jour qui suit la 0.1.10)

Depuis cette version, le paquet déclare deux langues (`fr-FR` d'abord, puis `en-US`) : l'app parle les deux, et le
Store la propose aussi aux personnes dont Windows est en anglais.

1. Dans la nouvelle soumission, **Paquets** : glisse le nouveau `career-os-store-x64.msix` (étapes 1 à 3 ci-dessus).
   Partner Center lit ses langues.
2. Retour à la page de la soumission : sous **Fiches du Store**, clique **Ajouter/supprimer des langues**.
   **English (United States)** apparaît dans « Langues prises en charge par tes paquets » ; s'il n'y est pas, ajoute-le
   avec **Gérer les langues supplémentaires**. Enregistre. (Facultatif : ajoute aussi **English (United Kingdom)**
   dans les langues supplémentaires et colle-y les mêmes textes.)
3. Clique **English (United States)** et remplis la fiche avec [`fiche-en.md`](fiche-en.md) :
   - **Nom du produit** : Career OS ;
   - **Description**, **What's new in this version**, **Product features**, **Short description**,
     **Search terms**, **Additional system requirements**, **Copyright and trademark info**, **Developed by**,
     **Additional license terms** : copie les blocs du fichier ;
   - **Screenshots** (Desktop) : les 10 captures de [`images/`](images), dans l'ordre `01` à `10` (les mêmes que pour
     la fiche française : elles sont en anglais) ;
   - **Store logos** : `logo-300.png`, `box-art-2160.png`, `poster-art-en-1440x2160.png` (slogan en anglais) et
     `hero-art-3840x2160.png` (sans texte, le même qu'en français), tous dans [`images/`](images) ;
   - **Trailer** : `trailer/career-os-trailer-1080p.mp4`, miniature `trailer/career-os-trailer-thumbnail-1920x1080.png`, titre « Career OS ».
4. **Fiche du Store (Français)** : remplace aussi la bande-annonce (la même vidéo anglaise, sans voix) et les 10 captures par celles de [`images/`](images) (les anciennes
   montraient l'interface d'avant), ainsi que le Poster art et le Super hero art, refaits à partir de ces captures.
5. **Tarification et disponibilité** : vérifie que tous les marchés sont cochés.
6. Soumets. Les deux fiches passent la certification ensemble.

Le site, le support et la politique de confidentialité restent ceux de **Propriétés** (une valeur pour toutes les
langues).

## Comment marche la version Store

- **Lanceur** `CareerOS.exe` (`packaging/windows/CareerOS.cs`) : démarre l'app sans fenêtre noire, ouvre le navigateur,
  affiche un message clair si le démarrage échoue (journal : `%USERPROFILE%\CareerOS\data\app\career-os.log`).
- **L'app voyage en archive** (`app.zip` dans le paquet) : le Store refuse les noms de fichiers avec crochets, que les
  pages de l'app utilisent (`[id]`). Au premier lancement de chaque version, une petite fenêtre « Préparation de
  Career OS… » s'affiche quelques secondes pendant que `unpack.mjs` (Node.js, chemins longs gérés) la décompresse dans
  l'espace privé de l'app (`%LOCALAPPDATA%\CareerOS-Store`, supprimé par Windows avec l'app) ; les anciennes versions
  sont effacées.
- **Données hors du dossier de l'app** (`scripts/app-home.mjs`), conservées à la désinstallation : réglages, documents
  et sauvegardes dans `%USERPROFILE%\CareerOS` ; la base dans `%USERPROFILE%\.careeros\db`. Les deux sur l'ordinateur,
  hors de Documents : il est souvent synchronisé par OneDrive (réglage par défaut de nombreux PC Windows 11), qui met
  les fichiers « en ligne seulement » et peut abîmer une base ouverte. `%LOCALAPPDATA%` ne convient pas non plus : pour
  une app du Store, Windows y redirige les écritures vers l'espace privé du paquet, supprimé à la désinstallation
  (vérifié sur la 0.1.7). `CAREER_OS_HOME` choisit un autre dossier (tests).
- **Déplacement des anciennes installations**, une fois, au premier lancement d'une nouvelle version, avant d'ouvrir la
  base et verrou tenu. D'abord la base (jusqu'à 0.1.7 dans `Documents\CareerOS\data\db`), puis les fichiers : le
  lanceur demande à Windows où est vraiment Documents (dossier connu, `OneDrive\Documents` compris) et passe
  `Documents\CareerOS` à `start-local.mjs` (`CAREER_OS_PREVIOUS_HOME`). Chaque fichier est copié à côté de sa place,
  vérifié (taille et SHA-256), puis mis en place ; un fichier « en ligne seulement » est téléchargé par cette lecture.
  Les anciens fichiers ne sont retirés que quand tout est vérifié, puis un `LISEZ-MOI.txt` (français, une ligne en
  anglais) dit dans l'ancien dossier où ils sont. Si un fichier du même nom existe déjà dans le nouveau dossier avec un
  autre contenu, rien n'est copié ni supprimé, l'ancien dossier reste utilisé et une note dans le nouveau liste ces
  fichiers ; si un fichier ne peut pas être lu (OneDrive fermé, pas d'internet), rien n'est supprimé et le lancement
  suivant reprend là où il s'était arrêté. L'état est noté dans `%USERPROFILE%\.careeros\dossier-careeros.txt` : une
  copie remise plus tard dans Documents n'est plus touchée.
- **Arrêt automatique** : sans fenêtre propre, l'app s'arrête 10 minutes après la fermeture du dernier onglet Career OS
  (chaque page se signale toutes les minutes ; base fermée proprement).
- **Double-clic pendant le démarrage** : un verrou (`career-os.lock`, à côté de la base, donc jamais synchronisé vers un
  autre PC) empêche d'ouvrir la base deux fois ; le second lancement attend et affiche l'app (aussi longtemps que dure
  un déplacement de fichiers). L'installation par commande utilise les mêmes dossiers et le même verrou : les deux ne
  peuvent pas ouvrir la base en même temps.
- **Claude Code et Codex ne sont pas inclus** (logiciels d'Anthropic et d'OpenAI, non redistribuables). Si l'assistant
  est voulu avec un abonnement, un bouton « Installer Claude Code » ou « Installer Codex » ouvre l'installateur de
  Windows (`winget`), qui affiche les conditions de l'éditeur et demande l'accord ; avec une clé, rien n'est installé ;
  Ollama s'installe à part. Tout le reste de l'app marche sans (règle 10.8.3 : un compte particulier ne peut pas
  exiger de clé pour les fonctions principales).
- **Signaler** sous chaque réponse de l'assistant (règle 11.16 sur l'IA générative).

### Tester sur ton PC avant de soumettre (facultatif)

Le paquet n'est pas signé (le Store le signe), donc il ne s'installe pas d'un double-clic. Pour essayer la même
disposition : active le **mode développeur** de Windows (Paramètres → Système → Espace développeurs), puis dans
`C:\Candidature` :

```powershell
$env:NEXT_OUTPUT='standalone'; npm run build; node scripts/build-scripts.mjs; node scripts/package-windows.mjs; node scripts/package-msix.mjs
```

```powershell
Add-AppxPackage -Register release\msix\layout\AppxManifest.xml
```

Career OS apparaît dans le menu Démarrer. Pour l'enlever : clic droit → Désinstaller.
