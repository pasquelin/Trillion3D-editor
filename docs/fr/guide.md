# Guide de l'éditeur

Trillion3D Editor est un éditeur de jeux 3D qui s'ouvre dans le navigateur (Chrome ou Edge
récents, WebGPU requis). Il reprend la disposition des grands éditeurs de jeu et l'apparence d'AI Desktop
Studio. Tout ce qu'on y fait à la souris, une IA peut le faire par MCP (voir `mcp.md`).

## Démarrer

`pnpm dev` puis http://localhost:5199. La première visite mesure la carte graphique pendant
quelques secondes : le viewport reste vide le temps de la mesure.

**Fichier › Nouveau projet** propose les modèles d'AI Desktop Studio : plateforme, première
personne, troisième personne, etc. Un projet vit dans le navigateur (stockage privé du site).
On peut aussi ouvrir un dossier du disque (**Fichier › Ouvrir un dossier**) : l'éditeur lit et
écrit alors directement dedans.

Un projet a la disposition d'AI Desktop Studio : son manifeste caché `.project.json` et, à la
racine, un dossier par sorte de fichier, tous créés avec le projet (même vides) pour qu'on sache
toujours où chercher :

| Dossier      | Ce qu'il range                                                                                           | Rôle         |
| ------------ | -------------------------------------------------------------------------------------------------------- | ------------ |
| `Scenes`     | les scènes (`.scene.json`)                                                                               | `scenes`     |
| `Models`     | les modèles 3D (`.glb`, `.gltf`, `.fbx`…, un modèle compilé) et les types de feuillage (`.foliage.json`) | `models`     |
| `Images`     | les images et les textures (`.png`, `.jpg`, `.ktx2`, `.hdr`…)                                            | `image`      |
| `Materials`  | les matières et instances de matière (`.mtlx`), les textures générées                                    | `materials`  |
| `Skyboxes`   | les ciels (`.gltf`), les panoramas générés                                                               | `skyboxes`   |
| `Animations` | les graphes d'animation (`.anim.json`)                                                                   | `animations` |
| `Audio`      | les sons et musiques                                                                                     | `audio`      |
| `GUI`        | les interfaces (`.ui.json`)                                                                              | `gui`        |
| `Controls`   | les cartes de contrôles (`.input.json`)                                                                  | `input`      |
| `Scripts`    | les scripts (`.ts`)                                                                                      | `code`       |
| `Sequences`  | les séquences de l'éditeur de séquences, cinématiques (`.seq.json`)                                                   | `sequences`  |
| `Effects`    | les systèmes de particules (`.particles.json`)                                                           | `effects`    |
| `Terrain`    | un dossier par terrain, au nom de son acteur (heightmaps, poids peints)                                  | `terrain`    |
| `Data`       | les tables de données (`.table.json`), les fichiers JSON des scripts, les profils de squelette           | `data`       |
| `Video`      | les vidéos (`.mp4`, `.webm`, `.mov`…), dossier créé à la première vidéo importée ou générée              | `video`      |

Le Content Browser montre ces dossiers à la racine du projet ; `.trash` est sa corbeille. Chaque
sorte a sa couleur, la même partout : l'icône du dossier et du fichier, la fenêtre « Nouveau… »,
le menu **Fichier › Nouveau fichier**, les filtres du Content Browser et, pour un modèle et un
effet, Placer des acteurs.

Le `+` du Content Browser suit le dossier ouvert : ce que le rôle de ce dossier sert à faire, un
système de particules dans `Effects`, une table dans `Data` ; dans `Images` ou `Audio`, rien à
fabriquer, seulement Importer. Un sous-dossier suit le rôle du dossier qui le contient. À la racine
du projet et dans un dossier sans rôle, tout est proposé. Le clic droit sur un dossier propose les
mêmes lignes.

En vue liste, chaque fichier montre son type, sa taille et sa date de modification (l'heure pour
aujourd'hui), et son dossier pendant une recherche, un filtre ou une collection. Un clic sur le titre
d'une colonne trie par elle, un second inverse l'ordre ; le menu **Trier** de la barre suit. Dans
un panneau étroit, les colonnes s'effacent, le nom reste. Les **Collections** sont dans la liste de
gauche, juste sous **Ma bibliothèque** : le `+` de leur ligne ou son clic droit en crée une (c'est
le seul endroit : le menu **Ajouter** crée des fichiers), un clic sur une collection montre ses
fichiers, et des fichiers glissés dessus la rejoignent sans quitter leur dossier. Dessous, les
**Favoris** : clic droit sur un dossier › **Ajouter aux favoris** l'y place, un clic sur un favori
montre son dossier, et son clic droit l'en retire. Une ligne Collections ou Favoris encore vide est
grisée, et sa bulle dit comment la remplir. Puis la ligne au nom du projet, qui se plie comme un
dossier et porte tous ses dossiers ; un clic dessus montre sa racine. En bas du panneau, chaque
élément du chemin mène à son dossier, celui affiché compris (il efface la recherche).

Chaque dossier de rôle porte le marqueur d'ADS, un fichier caché `.ai-desktop-studio-role` qui dit
ce qu'il range (le rôle du tableau). L'éditeur trouve un dossier par son rôle, pas par son nom :
renommé ou déplacé, il continue de servir, et un rôle sans dossier revient à son nom par défaut.
`sequences`, `effects`, `terrain` et `data` sont propres à l'éditeur : ADS lit leur marqueur comme
un dossier ordinaire. `Video` est celui d'ADS : l'éditeur le crée à la première vidéo importée ou
générée. Un `.webm` y est une vidéo, comme dans ADS ; un `.webm` qui n'a que du son et qu'une scène
ou un script nomme déjà continue de jouer. Le manifeste, les marqueurs et `.index/` (cache des rôles, journal de migration)
n'apparaissent dans aucune liste.

Un projet fait avant reçoit à son ouverture les dossiers qui lui manquent, avec leur marqueur ;
aucun dossier existant n'est renommé ni déplacé.

Un projet de l'ancienne disposition (`Content/…`, niveaux en `.level.json`) est migré tout seul à
son ouverture, ou à l'import de son `.zip` : les fichiers sont déplacés octet pour octet (chacun
vérifié avant que l'original parte), `project.json` devient `.project.json`, les `.level.json`
deviennent des `.scene.json`, et chaque chemin enregistré est réécrit dans les documents de
l'éditeur seulement (manifeste, scènes, interfaces, cartes de commandes, graphes d'animation,
chaînes des scripts `.ts`). Rien d'autre n'est rouvert : ni les données du jeu, ni le cache d'un
modèle compilé (`native/`). Un journal (`.index/pending-files.ndjson`) laisse une migration interrompue se finir à
l'ouverture suivante, et le Journal de sortie dit ce qui a été migré. Après la migration, un chemin
`Content/…` envoyé par une IA qui ne mène à rien reçoit une erreur qui donne le nouveau chemin.

Renommer ou déplacer un fichier ou un dossier (Content Browser, onglet, IA) fait suivre tout ce
qui le nomme : la scène garde son modèle et ses textures, l'interface ses images, le script ses
chemins. Un document ouvert suit son fichier : son onglet reste où il est, avec ses modifications
non enregistrées et son historique, et les chemins qu'il cite suivent aussi (un seul pas
d'annulation). Un fichier jeté à la corbeille garde son nom dans ce qui le cite ; restauré, il y
est à nouveau. Son onglet se ferme avec lui, ses modifications non enregistrées aussi, et le
restaurer ne le rouvre pas. Un déplacement
coupé (onglet fermé) se finit à l'ouverture suivante.

## L'écran

Une seule ligne d'en-tête : les menus, le bouton **Jouer**, le projet et la scène ouverts. Un
point signale des modifications non enregistrées.

| Zone            | Panneau                             | Rôle                                                                                                                       |
| --------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Gauche          | Placer des acteurs                  | Formes, lumières, caméra, départ du joueur, déclencheur, modèle : un clic les place, un glisser les pose à l'endroit voulu |
| Centre          | Viewport                            | La scène, rendue par le moteur                                                                                             |
| Droite, en haut | Outliner                            | Les acteurs de la scène : sélection, renommage, hiérarchie, visibilité                                                     |
| Droite, en bas  | Détails                             | Tous les réglages de l'acteur sélectionné ; sans sélection, ceux de la scène (ciel, gravité)                               |
| Bas             | Content Browser / Journal de sortie | Les fichiers du projet / les messages de l'éditeur, des scripts et des IA                                                  |

Dans la bande du bas, le Navigateur de contenu et la Bibliothèque sont à gauche ; le Journal de
sortie, les Problèmes et l'Historique sont à droite. La barre d'état ouvre et ferme les tiroirs du
bas et indique l'état du pont IA.

Tous les panneaux ont la même tête. La ligne de titre porte le nom, quelques boutons et la
fermeture. Un panneau de colonne qui se cherche ajoute une seule barre dessous : la recherche,
qui prend la place, avec ses filtres et son tri sur la même ligne (Placer des acteurs,
Outliner, Détails, Feuillage, Palette). Dans un tiroir du bas, large, cette barre est dans la
ligne de titre elle-même (Content Browser, Journal de sortie, Statistiques). Sans recherche,
pas de barre.

Chaque onglet n'a que les panneaux qui lui servent. Placer des acteurs, la
Qualité du rendu, le Mode de jeu, Paysage et Feuillage ne viennent qu'avec la scène (ou une de
ses séquences) ;
l'Outliner reste aussi pour une interface, dont il montre l'arbre. Détails vient avec la scène, une
interface, un personnage, une matière, un système de particules et une table de données : sur un
script, une image, un son, une carte de contrôles ou un graphe d'animation, il n'aurait rien à
dire de ce fichier, et une colonne qui n'a plus rien à montrer se ferme pour laisser la place au
centre. Avec une séquence au premier plan, Détails montre ses réglages de lecture et ce qui est
choisi sur sa bande, au-dessus de l'acteur sélectionné, qui reste modifiable ; un clic dans le
viewport ramène la scène au premier plan, et un clic sur la bande ramène la séquence.
Le Content Browser, le Journal de sortie, les Problèmes et l'Historique d'annulation restent
pour tous. Génération reste aussi sur le rail de tous les onglets, et ne s'ouvre que d'un clic.
Chaque sorte de fichier garde sa disposition : ce que vous ouvrez ou fermez sur une interface ne
change ni la scène ni un script, et la retrouve en y revenant. Une matière apporte ses panneaux
(voir « L'éditeur de matières »). Un panneau que l'onglet devant n'utilise pas quitte le rail et
le menu **Fenêtre**.

### Choisir un fichier

Partout où un réglage désigne un fichier du projet — une texture, un modèle, une matière, un son,
une scène, un avatar, une interface, des contrôles, un graphe, un clip, un script, un ciel —, la ligne
est la même :

```
Modèle   [▣ Hero                 ▾]  ←  🔍  ↗  ↺
```

- **L'image ou la glyphe** montre le fichier tenu ; le pointeur posé dessus l'agrandit, un
  double-clic l'ouvre dans son onglet.
- **Le nom** est celui du Navigateur de contenu (un modèle compilé s'appelle « Hero », pas
  `manifest.json`) ; la bulle donne le chemin, la sorte et le poids. Un fichier qui n'est plus dans
  le projet reste écrit, suivi de « (introuvable) » : rien ne le remplace en silence.
- **Un clic** ouvre la liste, la recherche déjà active : tapez quelques lettres du nom ou du
  dossier, ↑ ↓ pour choisir, Entrée pour prendre, Échap pour fermer. Les fichiers déjà utilisés
  dans la scène, puis les derniers choisis, viennent en tête. **Aucun** vide le champ quand il peut
  l'être. Au pied de la liste : ce qui crée un fichier pour ce champ (une image à peindre, une
  couche HLOD, un asset de ragdoll) et **Parcourir…**, une fenêtre avec tous les fichiers acceptés,
  par dossier et par sorte, en vignettes ou en liste ; un double-clic y choisit.
- **←** met dans le champ le fichier sélectionné dans le Navigateur de contenu ; **🔍** montre le
  fichier tenu dans le Navigateur de contenu ; **↗** l'ouvre dans son onglet ; **↺**, quand la ligne
  en a un, remet la valeur par défaut. Grisés, leur bulle dit pourquoi.
- **Glisser** un fichier depuis le Navigateur de contenu sur la ligne le met dans le champ ; un clic
  droit offre les mêmes commandes.

## Le viewport

- **Barre de gauche** : la perspective et le mode de vue (éclairé, fil de fer, rayons X,
  éclairage seul, ombres, matériaux, clusters, LOD).
- **Dessiner l'image de référence** (bas de la barre de gauche) : dessine la vue lentement, sans
  raccourci de calcul. Une barre dit l'étape atteinte. Le même bouton arrête le dessin ; ouvrir ou
  rouvrir un projet l'arrête aussi. L'image finie va dans le dossier des images du projet. Les particules et les animations y sont à leur début.
- **Barre de droite** : déplacer (W), tourner (E), mettre à l'échelle (R), axes monde ou local,
  aimantation (G), grille, statistiques du moteur (FPS, temps, mémoire), cadrer la sélection (F).
- **Clic** : sélectionner. **Maj ou Cmd + clic** : ajouter à la sélection. Un clic pendant
  lequel la caméra bouge — un vol au clavier, bouton tenu — déplace la vue et ne sélectionne rien.
- **Glisser gauche** : par défaut, comme dans les éditeurs professionnels, il déplace la caméra —
  monter ou descendre la souris avance ou recule au ras du sol, la gauche et la droite tournent la
  tête. Le **rectangle de sélection** est alors sur **Ctrl + Alt + glisser gauche** (Maj l'ajoute à
  la sélection) ; il prend ce qu'il touche. Dans une vue orthographique (dessus, face, côté), le
  glisser gauche trace toujours le rectangle. Les profils « Sélection et vol au clic
  droit », « Orbite au clic central » et « Vol au clavier » gardent le rectangle sur le glisser
  gauche ; le profil Personnalisé laisse choisir (réglage « Glisser au clic gauche »).
- **Navigation** : le profil choisi dans les réglages ; la fenêtre Réglages montre ses gestes.

## Le paysage (mode Paysage)

- **Menu de mode**, tout à gauche de la barre du viewport : **Mode sélection** ou **Paysage** (le
  mode Paysage n'est pas offert tant que le module Paysage est éteint).
  En Paysage, le panneau **Paysage** remplace Placer des acteurs à gauche.
- **Les outils sont dans la colonne d'outils du viewport** : Nouveau paysage, Importer une carte
  de hauteur, Générer, Composants, Spline, Sculpter (Maj : creuser), Effacer, Lisser, Aplanir,
  Rampe, Érosion, Érosion par l'eau, Bruit, Miroir, Région (Maj : effacer), Copier, Masque (Maj : effacer), Peindre le sol (Maj : effacer), Disperser, puis **Ajouter ▾**
  (terrain, retouche, dispersion, couche de peinture) et **Supprimer ▾**. Un outil choisit ce que fait un glisser du clic gauche sur le terrain ; Alt, le
  clic droit et le clic du milieu gardent la caméra. Un coup de pinceau s'annule d'un seul Cmd+Z.
  Ctrl+Alt et un glisser règlent le pinceau : vers la droite sa taille, vers le haut son
  adoucissement.
- **Le panneau Paysage ne montre que des réglages** : la section **Calques** (terrains, leurs
  retouches, dispersions ; l'œil masque, le cadenas fige la sculpture ou le placement), puis les
  sections de l'outil choisi :
  - **Nouveau paysage** : largeur, profondeur, résolution, hauteurs, puis **Créer** ;
  - **Importer une carte de hauteur** : un fichier du projet (OpenEXR, PNG 8 ou 16 bits, RAW
    16 bits), son ajustement à la grille (garder, rééchantillonner, étendre le bord, rogner), la
    taille d'un quad, la plage d'altitude, puis **Importer** ; **Exporter le relief** écrit le
    terrain armé en EXR, PNG 16 bits ou RAW 16 bits : le relief entier, la carte de base ou une
    retouche seule ;
  - **Composants** : **Ajouter ou retirer** des rangées de composants sur chaque bord, et **Taille
    des composants** pour rééchantillonner le terrain sans changer son étendue ;
  - **Générer** : un relief tiré d'un bruit (graine, échelle, octaves, crêtes, île, terrasses,
    érosion), écrit dans un nouveau fichier `.exr` ; les retouches restent par-dessus ;
  - **Réglages de l'outil** (intensité, et ceux de l'outil : modes d'Aplanir, seuil de
    l'Érosion, pluie, taille du bruit…) et **Pinceau** (rayon, adoucissement, profil du bord,
    argile pour Sculpter, type : cercle, alpha ou motif tirés d'un PNG du projet, composant ;
    **Sans bouger** pour que le pinceau agisse sans déplacer la souris) pour chaque pinceau ; ]
    et [ changent la taille, avec Cmd l'intensité, avec Maj+Cmd l'adoucissement ;
    un stylet presse selon sa pression ;
  - **Région** : peint une zone, teintée d'orange, que les autres pinceaux évitent (masque
    négatif) ou suivent ; **Copier** : **Copier la région** prend le relief dessous dans un gizmo,
    dessiné sur le terrain avec un aperçu du relief ; un clic sur le terrain le dépose ailleurs,
    les poignées de l'éditeur (W, E, R) le déplacent, le tournent et l'étirent (Y étire les
    hauteurs), la section **Gizmo** règle les mêmes valeurs, puis **Coller** ;
  - **Rampe** : deux clics sur le terrain posent ses bouts, un glisser déplace un bout, puis
    **Ajouter la rampe** ;
  - **Spline** : des routes et des rivières gardées dans la scène. Un clic sur un point le prend
    et le glisse, un clic sur la route y insère un point, un clic ailleurs en ajoute un au bout
    de la spline choisie (ou en commence une) ; Suppr retire le point choisi, Fin le remet au sol,
    Échap ne choisit plus rien. Chaque point a sa hauteur, sa largeur et ses côtés ; la spline,
    ses bouts, remblayer ou creuser et sa couche peinte. **Appliquer au terrain** redessine toutes
    les splines du terrain dans sa retouche « Splines » ;
  - **Lisser** : **Lissage fin**, le filtre qui garde les grandes formes ;
    **Aplanir** : avec une cible, une grille d'aperçu à sa hauteur suit le pinceau, et la pipette
    prend la hauteur d'un clic sur le terrain ; **Érosion** : **Dureté des couches** ;
  - **Miroir** : la moitié recopiée, la ligne (dessinée dans la vue) et le fondu, puis
    **Appliquer le miroir** ;
  - **Couches de peinture** pour Peindre le sol : jusqu'à quatre textures, une par couche (rouge,
    verte, bleue, alpha) de l'image des poids, et l'info de chaque couche : son **matériau
    physique** (lu par les scripts sous les pieds, `game.surfaceAt`), sa **dureté** pour
    l'Érosion, son **poids minimal** ; l'effet du pinceau (peindre, lisser, aplanir, bruit) et
    une valeur cible ;
  - **Masque** pour l'outil Masque : limite une retouche à une zone peinte, une plage de hauteurs
    ou de pentes ;
  - pour Disperser, la couche de sol d'où **Générer automatiquement** déduit le masque.
- **Le calque choisi s'affiche dans Détails**, comme un acteur : la place et les hauteurs d'un
  terrain, la force d'une retouche, les règles (densité, espacement, échelle, rotation, pente,
  altitude, suivi du relief) et les modèles d'une dispersion.
- Le format est celui d'AI Desktop Studio (`world.layers` de la scène, heightmap OpenEXR, poids
  PNG, rangés dans `Terrain/<Nom>/`, au nom de l'acteur, `<Nom>-2` s'il est pris ; un terrain
  plus ancien garde son dossier `<Nom>_<id>`) : un terrain passe d'une application à l'autre. Les
  splines et les infos de couche, qu'ADS n'a pas, sont gardées à côté (`landscape` de la scène),
  qu'ADS ignore. Toutes ces commandes sont des actions
  `terrain.*` (voir `editor.listActions`).

## Le feuillage (mode Feuillage)

- **Menu de mode** : **Feuillage**. Le panneau **Feuillage** remplace Placer des acteurs.
- **Palette** : déposez un modèle compilé sur « Déposer un modèle ici » pour créer un type de
  feuillage. La case cochée dit quels types les outils peignent ; un clic sur la ligne montre ses
  réglages dans **Détails** (Peinture, Placement, Instances, Procédural, aux valeurs par défaut :
  densité pour 10 m × 10 m, rayon, échelles, décalage Z, alignement, pente, hauteur,
  couches du terrain permises ou exclues, collision avec le monde, distance d'affichage). Un
  modèle déposé sur la ligne **Modèle** de Détails le remplace. La recherche, sous le titre du
  panneau, filtre la palette par nom ; chaque ligne montre une vignette de son modèle.
- **Types partagés** : **Fichier › Nouveau… › Type de feuillage** crée un fichier `.foliage.json`
  (dans Models) depuis un modèle de départ — Par défaut, Arbre, Buisson, Herbe,
  Rocher — et le met dans la palette ; **Enregistrer comme type partagé**, dans Détails, en fait
  un d'un type de la scène. Déposé sur la palette d'une autre scène, le fichier y apporte son
  modèle et ses réglages ; les modifier dans une scène réécrit le fichier, et chaque scène qui
  l'utilise les reprend à son ouverture.
- **Colonne d'outils**, dans l'ordre : Sélectionner (un clic, Ctrl ou ⌘ ajoute), Lasso
  (Maj retire), Tout sélectionner, Sélectionner les invalides, Désélectionner, Peindre (Maj
  efface), Réappliquer, Une instance, Remplir (un terrain entier ; Maj le vide), Effacer, puis
  Supprimer et Poser au sol pour la sélection. `[` et `]` changent la taille du pinceau,
  Ctrl+`[` `]` la densité de peinture et Ctrl+Maj+`[` `]` celle d'effacement ; I maintenu, un clic
  de Peindre pose une seule instance ; F cadre la sélection, Suppr la supprime, Fin la pose au
  sol. Avec Sélectionner ou Lasso, les poignées de l'éditeur (W, E, R) déplacent, tournent ou
  mettent à l'échelle la sélection ; Alt en déplace des copies. La pression d'un stylet règle ce
  qu'un coup de pinceau pose ou retire. Un trait s'annule d'un seul Cmd+Z.
- **Réglages de l'outil** : taille du pinceau, densités de peinture et d'effacement, mode d'Une
  instance, ce que Réappliquer réécrit ; **Filtres** : paysage, et les cubes, sphères, cylindres
  et plans de la scène.
- **Volumes procéduraux** : **Ajouter un volume** pose une boîte ; dans Détails, ses types, sa
  graine et **Resimuler**, qui fait pousser la simulation (semis, étapes, ombre,
  priorité) sans toucher au feuillage peint.
- **Herbe** : déposez un modèle sur « Herbe » ; dans Détails, la couche de peinture du terrain où
  elle pousse et ses variétés (densité, grille, échelle, rotation, alignement, distance
  d'affichage). Elle repousse autour de la caméra dès que la couche est peinte.
- Les actions sont `foliage.*`. Ce qui manque au moteur pour un million d'instances affichées est
  dans `ecarts-moteur.md`, « Feuillage » ; l'audit complet dans `audit-vegetation.md`.

## La bibliothèque de modèles

Tout ce qui se crée part d'un modèle : un effet de particules, une séquence, une matière, une
interface, une carte de contrôles, un type de feuillage, une scène, un graphe d'animation, un script.
La liste complète est dans [bibliotheque.md](bibliotheque.md).

- **Écran de départ.** Un projet ouvert sans aucun document montre la bibliothèque au centre, sous
  « Pour commencer, choisissez un modèle ». Elle s'ouvre sur **Scène**, la scène de base déjà
  choisie : **Créer** la crée et l'ouvre. Un clic sur une autre tuile montre ce qu'elle fait, un
  double-clic la crée. Sa recherche et son choix sont les siens : le panneau Bibliothèque du bas
  n'en bouge pas. Dès qu'un document s'ouvre, il prend le centre.
- **Fenêtre « Nouveau document ».** La ligne de tuiles montre les essentiels du type. Sa dernière
  tuile, **Voir plus**, ouvre la bibliothèque de ce type : les familles à gauche, la recherche, les
  tuiles, et à droite ce que fait le modèle choisi, joué en direct pour un effet. **Choisir** revient
  à la fenêtre, où le nom et l'arborescence des dossiers attendent ; le modèle choisi passe en tête
  de la ligne et donne son nom au document, tant qu'on n'a rien tapé.
- **Panneau Bibliothèque** (à côté du Navigateur de contenu, **Fenêtre › Bibliothèque**). Tous les
  types, et une recherche qui les traverse tous. Un double-clic crée le document et l'ouvre. Glisser
  un effet dans la scène crée le fichier et le place là où il tombe ; glisser une matière ou un script
  sur un acteur crée le fichier et le lui donne.

Un modèle ne contient rien de caché : c'est un document normal, à modifier ensuite. Les effets
utilisent les modules du moteur, sans code. Un effet qui se joue une seule fois (flash de tir,
explosion, impact) se relance dans l'aperçu ; dans le jeu, `game.spawnEffect` le déclenche.

## Les effets de particules

- **Fichier › Nouveau fichier › Système de particules** : un système (`Effects/*.particles.json`), à partir d'un modèle — Feu, Fumée, Étincelles, Pluie, Poussière,
  Magie, ou Vide.
- Son onglet montre l'**aperçu** (Relancer, Activer / Désactiver, Rafale ; le nombre de particules
  et de pools) et la **boucle** de chaque émetteur. Dans le panneau **Détails** : les émetteurs, puis
  la pile de l'émetteur choisi, par étape (émission, naissance, vie des particules, rendu), chaque
  étape offrant les modules que le moteur sait jouer, ses réglages avancés, repliés, et enfin les
  paramètres utilisateur. Un réglage qui a un bouton de lien peut lire un paramètre utilisateur. Ce
  qui ne change rien à l'image dans l'état présent se grise, et sa bulle dit quoi faire d'abord : une
  ouverture à 180° grise la direction. Un module ou un émetteur éteint cache ses réglages. Une
  modification se voit tout de suite, dans l'aperçu comme dans le viewport.
- **Placer des acteurs › Effets visuels** ou **› Volumes** (ou **Acteur › Sphère de brouillard**)
  pose une **Sphère de brouillard**. Trois cercles montrent sa taille dans la vue. Son rayon est de
  5 mètres, multiplié par la plus grande échelle de l'acteur. **Détails** règle ses densités, sa
  couche, sa couleur, sa lumière propre et sa priorité. Le jeu la dessine aussi, sans les cercles.
  Le moteur cache le brouillard à moins de 10 mètres de la caméra : le réglage
  `fogSphereStartDistance` change cette distance.
- **Placer des acteurs › Effets visuels** (ou **Acteur › Réflexion plane**) pose une **Réflexion
  plane**, un miroir exact. Posez son cadre sur un sol, un bassin ou une vitre. La flèche montre le
  côté qui reflète. Le miroir porte à 20 mètres de chaque côté, multipliés par l'échelle. Le matériau
  de la surface doit être lisse. **Détails** règle la taille de l'image, son flou et son fondu.
  **Cachés du miroir** liste les acteurs que le miroir ne dessine pas, comme le plan de l'eau.
- **Placer des acteurs › Effets visuels** ou **› Volumes** (ou **Acteur › Capture de réflexion**)
  pose une **Capture de réflexion**. Elle donne aux surfaces d'une pièce les reflets de cette pièce.
  Ajustez sa boîte aux murs avec l'échelle, ou choisissez une sphère et son rayon. Un petit repère
  montre le point de capture. Le moteur capture la pièce tout seul quand la scène change. Le bouton
  **Capturer** la capture de nouveau, tout de suite. Un agent lance `viewport.captureReflections`.
- **Placer des acteurs › Effets visuels** (ou **Acteur › Eau**) pose une **Eau** : un lac clair de
  20 mètres de côté, un mètre au-dessus du sol. Creusez le sol ou montez l'eau pour voir le fond.
  **Détails** montre d'abord l'essentiel : aspect (ruisseau, lac, mer, eau trouble), taille, teinte,
  clarté, hauteur des vagues, motifs de lumière et rides. Le reste est dans quatre replis : **Vagues**,
  **Flottaison**, **Sous l'eau** et **Avancé**. **Avancé** contient aussi tous les réglages de l'eau du
  moteur ; la bulle de chacun dit s'il coûte du temps d'image. La première eau d'une scène allume les motifs de lumière
  et les rides, même collée. Ces deux réglages valent pour toutes les eaux de la scène : un aspect les
  change seulement si la scène n'a pas d'autre eau. Les motifs demandent un soleil qui projette
  des ombres : celui du ciel ou une lumière directionnelle. Une vague plus de 64 fois plus courte que
  le plus grand côté des eaux à la même hauteur n'est pas dessinée et ne porte rien. Un maillage de physique dynamique flotte s'il est plus léger que l'eau. Un agent
  lance `water.applyPreset`.
- **Placer des acteurs › Volumes** (ou **Acteur › Volume sans eau**) pose un **Volume sans eau**. L'eau
  ne se dessine pas dans sa boîte. Attachez-le à la coque d'un bateau pour garder l'intérieur sec.
  Avec deux eaux ou plus, **Détails** choisit celles qu'il coupe.
- **Placer des acteurs › Effets visuels** (ou **Acteur › Effet de particules**, ou un
  `.particles.json` glissé dans le viewport) pose un acteur qui joue un système ; **Détails** choisit
  le système, le démarrage automatique et les valeurs des paramètres pour cet acteur.
- En jeu, un script le pilote (`game.effect`, `game.spawnEffect`, voir `scripts.md`) et une
  séquence l'active ou le désactive (piste « Actif »). Les limites du moteur sont dans
  `ecarts-moteur.md`, « Particules » ; l'audit dans `audit-particules.md`.

## Les ciels

- **Fichier › Nouveau fichier › Ciel** : un ciel (`Skyboxes/*.gltf`), le même fichier qu'AI Desktop
  Studio, qui s'ouvre dans les deux. Un `.gltf` est un ciel parce qu'il est dans le dossier du rôle
  `skyboxes`, où qu'on l'ait renommé ou déplacé ; ailleurs, c'est un modèle.
- Son onglet montre le ciel : à l'intérieur avec ses objets de test (la vue **360°**), ou à plat
  (**Équirect**, **Croix**, **6 faces**). La barre change de vue (touche V, un clic les fait
  défiler, un survol les liste) et montre ou cache les objets de test (touche P). À 360°, glisser
  depuis le soleil le déplace, en un seul pas d'annulation ; glisser ailleurs tourne la tête.
- Dans le panneau **Détails** : la **Projection** et les **Repères** (rien de cela n'est enregistré),
  la **Source**, le **Soleil**, les **Ajustements** (exposition, contraste, saturation, température,
  teinte, rotation de l'horizon, flou), l'**Environnement**, puis la **Génération**, repliée, qui dit
  ce qui a produit l'image. Rien ne réécrit un pixel : le fichier d'image reste tel quel.
- La source est une image du projet, ou une vidéo à 360° : à choisir dans la liste, dans le
  sélecteur (les vidéos y montrent leur première image), ou à déposer sur l'onglet ou sur la ligne.
  Il faut un panorama **équirectangulaire** : tout le tour à 360° déplié à plat, une image deux fois
  plus large que haute (les bulles le disent).
- Un ciel vide propose **Choisir une image ou une vidéo** et **Générer un ciel**, qui ouvre le
  panneau Génération sur la famille Ciel. Un fichier disparu, abîmé, une vidéo illisible (ou qui n'a
  que du son) sont dits au centre, avec le fichier et le moyen d'en choisir un autre.
- Une image générée n'arrive jamais seule dans un ciel : elle est rangée dans `Skyboxes/`. Un
  double-clic sur une image rangée dans `Skyboxes/` ouvre son ciel : celui qui l'accroche déjà, ou un
  nouveau `.gltf` à son nom, créé à côté et enregistré (`skybox.openPicture` pour une IA). Les faces
  d'un export restent des images. Le clic droit **Envoyer vers › Mettre derrière la scène**
  accroche l'image, la vidéo ou le ciel `.gltf` derrière la scène ouverte, comme la ligne **Ciel**
  de Détails, en un pas d'annulation (derrière les nuages et le brouillard sous Ciel physique ;
  grisé, en le disant, sans scène, ou pour un `.gltf` hors de `Skyboxes/`, qui est un modèle).
  **Mettre dans le ciel ouvert**, lui, pose l'image ou la vidéo sur le ciel en cours d'édition
  (grisé, en le disant, quand aucun ne l'est), et **Ouvrir comme ciel** fait comme le double-clic ;
  sous `Skyboxes/`, **Afficher l'image** ouvre le fichier lui-même dans l'éditeur d'images (un
  `.hdr` ou un `.exr` en flottants : voir « Retoucher un ciel HDR »). La génération retient le
  modèle qui a fait l'image, ni le prompt ni la graine, que l'éditeur ne garde pas. Le panneau
  **Génération** se met sur la famille Ciel quand un ciel est devant.
- **Fichier › Exporter le ciel** écrit dans un nouveau dossier `Skyboxes/<nom>/` (`<nom> 2` quand le
  premier existe : un export n'en remplace jamais un autre) : les six faces (512, 1024 ou 2048) ou un
  panorama `.hdr` ou `.exr`, ajustements appliqués ; d'une vidéo, sa première image. Les lignes sont
  grisées, en disant pourquoi, sur un ciel sans source. L'export prend quelques secondes (environ 6 s
  à 2048) : la barre d'état montre « 1 tâche » et sa progression, un clic dessus la liste et
  l'interrompt. À la fin, une notification dit combien de fichiers et dans quel dossier, avec
  **Afficher dans le Navigateur de contenu** ; un échec y est dit aussi.
- Un `.gltf` venu d'ailleurs qui contient plus qu'un ciel (un maillage, une autre lumière, une
  extension) s'ouvre, mais refuse d'être enregistré : l'écraser effacerait le reste.
- **Derrière une scène** : Détails, sans sélection › **Arrière-plan** › **Fond : Skybox**, puis la
  ligne **Ciel** : un ciel du projet, une image ou une vidéo à 360°, choisis dans la liste ou glissés
  depuis le Navigateur de contenu. Un double-clic sur la ligne ouvre le ciel. Sans fichier dans le
  projet, le choix ne change rien : la ligne attend qu'on y dépose un ciel. On le retrouve en Play et
  dans le jeu exporté, qui emporte le ciel, son image et sa vidéo ; un fichier déplacé ou renommé
  reste lié, et un fichier illisible est dit dans le journal, la scène restant dessinée.
- Une image ou une vidéo seule s'affiche telle quelle, sans soleil. Un ciel apporte ses ajustements,
  son soleil, son intensité et son « afficher le fond », et ce qu'on change dans son onglet se voit
  aussitôt dans la scène, sans enregistrer ; sans onglet ouvert, c'est son fichier qui compte.
- **Avec le module de ciel** : choisir Skybox éteint l'atmosphère, le soleil, le brouillard et les
  nuages et garde la lumière du ciel, qui prend sa lumière dans l'image et tourne avec elle ; ses
  autres champs restent ceux de la scène. Revenir au Ciel physique les rend tels qu'ils étaient.
  Chaque partie se rallume dans sa section, avec ses réglages. Les nuages ont besoin de l'air : sans
  lui ils ne dessinent rien, et leur interrupteur reste grisé. On rallume donc l'atmosphère d'abord,
  puis les nuages. Rallumer l'atmosphère (ou le brouillard, ou le soleil) ramène le Fond à « Ciel
  physique », l'image derrière : le brouillard et les nuages se dessinent devant elle, et l'air la
  voile d'autant plus qu'on regarde bas. Le soleil du module, s'il est allumé, est le seul soleil :
  celui du ciel s'efface.
- **Une image sous le Ciel physique** : choisie dans la ligne **Ciel** quand le Fond est Ciel
  physique, elle se place derrière le ciel sans rien éteindre ; l'air, le soleil, le brouillard et
  les nuages restent tels quels, le Fond aussi, et la retirer ne change aucune partie. Sous Couleur,
  elle devient le fond à elle seule (Skybox). Choisir **Ciel physique** dans la liste Fond retire
  l'image (elle reste dans le projet), alors que rallumer l'atmosphère la garde derrière le ciel.

## Les tables de données

- **Fichier › Nouveau fichier › Table de données** : une table (`Data/*.table.json`), à partir d'un
  modèle — Vide, Objets ou Ennemis. Des lignes nommées et des colonnes typées : texte, nombre,
  booléen, couleur, fichier du projet.
- Son onglet montre la vue **Table** : une barre (ajouter, dupliquer, supprimer une ligne, importer
  et exporter un CSV, chercher) et un tableau en lecture, une ligne par donnée, une colonne par
  colonne, `Name` d'abord. Un clic choisit une ligne, un clic droit ouvre son menu (dupliquer,
  monter, descendre, copier, coller, supprimer). La vue **JSON** montre le fichier tel qu'il est écrit.
- Dans le panneau **Détails** : la section **Ligne** modifie la ligne choisie, son nom puis une
  ligne par colonne ; la section **Colonnes** ajoute, renomme, retype, donne une valeur par défaut
  et retire. Renommer une colonne garde les valeurs ; changer son type garde ce qui se convertit, et
  met la valeur par défaut pour le reste. La colonne `Name` porte la clé de chaque ligne, unique :
  elle ne se retire pas.
- **CSV** : la première ligne porte les noms des colonnes, la colonne `Name` les clés. Un import
  remplace les lignes, en une étape annulable. Il refuse un fichier dont une colonne est inconnue ou
  manque, et dit laquelle ; une cellule du mauvais type, et dit à quelle ligne.
- Un fichier `.json` ordinaire reste un fichier de données, ouvert dans l'éditeur de code. Un script
  lit les tables et ces fichiers avec `game.data` (voir `scripts.md`), le jeu exporté aussi.
- Les actions sont `dataTable.*`.

## Placer une texture

Sur un objet, ou sur une matière, **Détails** sépare les valeurs (section **Matière**), les images
(**Textures**) et l'endroit où elles se posent (**Placement**). Chaque image se choisit comme tout
fichier (voir « Choisir un fichier ») : sa liste montre l'image de chaque fichier à côté de son nom,
et le chemin complet est dans sa bulle.

- **Une image multiplie la valeur au-dessus d'elle.** La Couleur teinte la Couleur de base (blanc :
  l'image telle quelle). Une carte de métallicité ne change rien tant que la Métallicité est à 0, une
  carte d'émission ne montre rien tant que l'Émission est noire. La bulle de chaque carte le dit.
- **Mode** dit comment l'image se pose :
  - **Étirer sur la forme** : chaque face montre l'image une fois.
  - **Répéter au mètre** : **Répétition** images par mètre, sur un mur comme sur un sol. Mettre
    l'objet à l'échelle étire le motif.
  - **Aligner sur le monde** : la même densité, lue à l'endroit où l'objet se trouve. Le motif
    continue d'un objet à son voisin, garde sa taille quand l'objet grandit, et suit la position
    quand il bouge. En jeu, un objet que la physique déplace garde le motif de son point de départ.
    Sur une forme ronde, le motif se raccorde mal là où la projection change d'axe.
- **Répéter une texture et la raccorder** : Mode sur Répéter ou Aligner, puis **Répétition** pour la
  taille (2 donne une image tous les 50 cm), **Décalage U** et **Décalage V** pour faire tomber un
  joint au bon endroit (comptés en répétitions : 0,5 décale d'une demi-image ; le motif glisse à
  l'opposé de la valeur, comme dans le moteur), **Rotation** en degrés.
- Toutes les cartes d'une matière se répètent, glissent et tournent ensemble.
- Une matière (`.mtlx`) qui règle son placement le donne à tous les objets qui la portent ; une qui
  n'en dit rien laisse celui de l'objet.

Un agent écrit les mêmes champs : `uvMode` (`stretch`, `repeat`, `world`), `tilesPerMetre`,
`uvOffsetU`, `uvOffsetV`, `uvRotation`, dans `material` avec `level.updateActor`, ou avec
`material.setSurface` pour une matière. Une scène sans ces champs reste telle quelle.

## L'éditeur de matières

- Une matière (`Materials/*.mtlx`) ou une fonction de matière s'ouvre sur son **graphe**, qui
  prend tout le centre : une grille, le mot « Matière » (ou « Fonction ») en filigrane, le zoom en
  haut à droite (« Zoom −3 », « Zoom 1:1 »). Sa colonne d'outils : Tout cadrer (F), Aperçus des
  nœuds, Commentaire (C), Créer une instance de matière.
- Autour du graphe : **Aperçu** en haut à gauche (la matière éclairée sur son support ; support,
  fond, rotation, recentrer), **Détails** dessous (la matière, ou le nœud choisi), la **Palette** à
  droite (une recherche et une catégorie sur une ligne, les nœuds par famille : glissé sur le
  graphe, un nœud se pose là où on le lâche ; un double-clic le pose au milieu de la vue) et les
  **Statistiques** en bas (dans leur ligne de titre, les nœuds que les sorties atteignent, les
  lectures de texture, « Compile » ou le nombre d'erreurs ; dessous, les erreurs une par ligne :
  un clic choisit son nœud). Ces panneaux ont leur propre disposition : en fermer
  un à côté d'un graphe le laisse ouvert à côté de la scène.
- Une matière sans graphe s'ouvre sur son graphe de départ : sa couleur, sa rugosité et son métal
  en trois paramètres branchés sur le nœud de la matière, si bien qu'elle se dessine comme avant.
  Le fichier ne change qu'à la première modification du graphe, qui écrit ce graphe (un agent le
  fait avec `material.useGraph`).
- Un nœud de paramètre porte son nom en titre et, dessous, « Param. » et sa valeur ; un vecteur ou
  une couleur montre sa teinte sous l'en-tête ; un nœud à une seule sortie et sans entrée porte son
  point sur la ligne de sa valeur. Les points des canaux sont colorés — R rouge, G vert, B bleu, A
  gris, le reste blanc — vides tant qu'aucun fil n'y tient, pleins dès qu'un fil y tient.
- Clic droit (ou double-clic) sur le fond : la même palette, en menu sous le pointeur. Tirer
  depuis une sortie et lâcher sur le fond l'ouvre aussi, pour un nœud déjà branché.
- **Sélectionner** : un clic sur l'en-tête d'un nœud ; ⇧ ou ⌘ + clic en ajoute. Tirer sur le fond
  trace un rectangle de sélection : il prend chaque nœud qu'il touche, même en partie (le nœud de
  la matière compris), et un commentaire seulement par son titre — si bien qu'un rectangle tracé
  dans un commentaire prend ses nœuds sans lui. ⇧ ajoute à la sélection, ⌘/Ctrl en retire, sans
  touche le rectangle la remplace ; un clic sur le fond la vide. Glisser l'un des nœuds choisis les
  déplace tous ; **C** pose un commentaire autour d'eux.
- **Se déplacer dans le graphe** : deux doigts sur le trackpad ou la molette, ou glisser avec le
  bouton droit, le bouton du milieu, ou Espace + bouton gauche. Le pincement zoome autour du pointeur,
  à la souris Ctrl (ou ⌘) + molette ; **F** cadre tout. Un clic droit qui ne bouge pas (moins de
  4 px) ouvre la palette sur le fond, et le menu du nœud sur un nœud (il le choisit d'abord).
- **Aligner** (au moins 2 nœuds choisis, le graphe ayant le clavier) : ⇧W les hauts, ⇧S les bas,
  ⇧A les bords gauches, ⇧D les bords droits, **Q** redresse les fils. Le menu du nœud, sous-menu
  **Alignement**, ajoute au milieu, au centre et la répartition horizontale ou verticale (au moins
  3 nœuds : le premier et le dernier restent, les autres se placent à écarts égaux) ; une ligne
  grisée dit pourquoi. « Au milieu » et « au centre » visent la moyenne des milieux. **Redresser
  les fils** ne compte que les fils entre deux nœuds choisis : le nœud qui en a le plus ne bouge
  pas, et de proche en proche chaque nœud monte ou descend une fois pour que ses fils vers lui
  soient droits (la moyenne s'il y en a plusieurs). Les commentaires choisis ne bougent pas. Chaque
  alignement est une seule étape d'annulation, l'action `material.alignNodes` d'un agent.
- Une **instance de matière** garde son aperçu au centre et Détails à gauche (le parent, les
  surcharges) : pas de graphe, de Palette ni de Statistiques.
- Le panneau Statistiques compte les nœuds et les lectures de texture d'un graphe, pas encore son
  coût en instructions, que le moteur donne pourtant (`material.cost`).

## L'éditeur d'images

- Une image du projet (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`) s'ouvre d'un double-clic
  dans l'**éditeur d'images** : la toile sur le damier de transparence, les règles, la colonne
  d'outils à gauche, la barre d'options à côté et la barre de zoom en bas à droite. Un film, une
  `.ktx2` ou une `.hdr` restent dans la visionneuse. Une image a 2048 pixels de côté au plus : une
  plus grande s'ouvre sur un message qui dit sa taille et un bouton **Réduire à 2048 px**, qui
  l'ouvre réduite, ses proportions gardées. Son fichier n'est jamais écrit : le premier ⌘S crée à
  côté une nouvelle image, `Mur-2048.png` pour `Mur.png` (`Mur-2048 2.png` si ce nom ou son `.ora`
  est pris ; un `.hdr` ou un `.exr` dans son format ; l'image d'un modèle à côté du modèle, le
  modèle laissé tel quel), avec son propre `.ora` si elle a des calques. L'onglet passe à ce
  fichier, le journal dit où et pourquoi, et ce qui utilisait l'original l'utilise toujours ; en
  attendant, le coin de la toile annonce « Enregistrée à côté, réduite à 2048 px ». Un `.ora` à
  côté de l'original reste tel quel, l'image s'ouvrant telle qu'on la voit. Placée dans une autre
  image, une source plus grande est lue déjà réduite.
- **Outils**, dans la colonne de gauche ; un groupe montre ses variantes au survol, et chaque bulle
  dit ce que fait l'outil et sa touche :
  - **Curseur** : V le **Déplacement** (le calque actif ; les flèches le décalent d'un pixel, ⇧ de
    dix), H la **Main** (la barre d'espace aussi, quel que soit l'outil) ;
  - **Cadre** : C le **Recadrage** ; pendant qu'un cadre est posé, ✓ et ✕ apparaissent dans la
    barre d'options : ⏎ ou ✓ rogne, Échap ou ✕ abandonne. ⌘Z rend le cadre et les pixels
    retirés. ⇧C la **Découpe** : un glissement trace une **tranche**, un rectangle nommé (« Tranche
    1 »…) en pixels entiers dans l'image ; un clic dans une tranche la choisit et la déplace, les
    poignées de la tranche choisie la redimensionnent. Les tranches ne s'affichent, avec leur nom,
    que sous cet outil ; Détails › Tranches règle la tranche choisie (nom, X, Y, largeur, hauteur)
    et la supprime. Fichier › Exporter l'image › **Tranches et atlas** écrit chaque tranche dans son
    PNG à côté de l'image (`Image-coin.png`) et l'atlas `Image.slices.json` qui dit où chacune se
    trouve (`{ image, width, height, slices: { coin: { x, y, width, height, file } } }`), comme une
    planche de sprites ; un export précédent des mêmes noms est remplacé ;
  - **Sélection** : M le **Rectangle**, l'**Ellipse**, L le **Lasso**, W la **Baguette magique**
    (un clic prend sur le calque actif, tel qu'il s'affiche, la couleur cliquée et ses voisines à
    la **tolérance** près, 0 à 255 par canal, alpha compris ; **contiguë**, seule la zone d'un
    seul tenant autour du clic, sinon tout le calque ; **lissage**, coché par défaut, un bord
    adouci sur un pixel ; **échantillonner tous les calques**, l'image telle qu'elle s'affiche
    plutôt que le calque actif ; la tolérance dans la barre d'options, le reste dans Détails ›
    Sélection), ⇧W la **Sélection rapide** (un pinceau : chaque trait étend la sélection aux zones
    de couleur proche sous lui, jusqu'à leurs bords ; ⌥ retire ; sa taille dans la barre d'options,
    l'échantillonnage dans Détails › Sélection ; Échap pour repartir de rien). Tant qu'un outil de
    sélection est armé, Détails ouvre sa section **Sélection**. La barre d'options choisit
    nouvelle, ajouter, soustraire ou intersection ;
    ⇧ au départ ajoute, ⌥ soustrait, les deux intersectent. Glisser dans la sélection la déplace
    (sauf à la baguette et à la sélection rapide, qui sélectionnent toujours), les flèches aussi.
    ⌘A tout, Échap rien, ⇧⌘I inverse. Échap fait une chose à la fois, dans cet ordre : abandonner
    un filtre en attente, terminer le sous-tracé de la plume, abandonner le recadrage, et
    seulement ensuite désélectionner. Le pinceau, la gomme, le tampon, les correcteurs, le flou, la
    netteté, le pot, le dégradé et Effacer restent dans la sélection. Une sélection **adoucie**
    (contour progressif, lissage) les estompe le long de son bord ; ses fourmis suivent la ligne des
    pixels sélectionnés à moitié ;
  - **Modifier la sélection** (menu Image) : **Contour progressif** adoucit le bord, **Dilater** et
    **Contracter** l'élargissent ou la rétrécissent (coins arrondis ; le bord de l'image reste
    sélectionné), **Lisser** efface les miettes, bouche les trous et arrondit les angles, **Cadre**
    garde une bande le long du bord. Tous prennent le **rayon de modification** de Détails ›
    Sélection (4 px au départ). Dilater, Contracter, Lisser et Cadre rendent un bord net :
    adoucissez après. **Étendre** ajoute les pixels voisins de couleur proche, à la tolérance de la
    baguette, un peu plus loin à chaque fois ; **Généraliser** ajoute tous ceux de l'image ;
  - **Forme** : U le **Rectangle**, ⇧U le **Trait**, A la **Flèche**, O l'**Ellipse**, le
    **Polygone** et l'**Étoile** (leurs pointes dans le menu Réglages de l'outil de la barre
    d'options, et dans Détails une fois la forme tracée). Une forme est un calque qui reste
    modifiable (Détails). **« Image… »** (et Image › Placer une image…) ouvre le sélecteur d'images
    du projet et pose celle choisie sur un nouveau calque, à son nom, centrée et réduite pour tenir
    dans l'image si elle est plus grande, puis arme le Déplacement pour la placer (le cadre la
    déplace, la met à l'échelle, la tourne). Une image glissée depuis le Navigateur de contenu sur
    la toile est posée de même ;
  - **Dessin** : B le **Pinceau**, ⇧B le **Crayon** — il peint des pixels entiers, sans lissage,
    comme celui de Photoshop : à 1 px, le pixel sous le pointeur, ce que le pixel art demande —,
    P la **Plume**, qui trace des chemins
    vectoriels comme celle de Photoshop : un clic pose un point d'angle, un glissement un point
    lisse dont les poignées suivent la main (⌥ pendant le glissement les sépare), ⇧ tient à 45° ;
    un clic sur le premier point ferme le sous-tracé, Échap le termine (la sélection reste) ; le
    clic suivant en commence un autre dans le même tracé. Sans sous-tracé en cours, un clic sur un
    segment ajoute un point, sur un point le supprime, sur le dernier point d'un sous-tracé ouvert
    reprend le tracé de là ; ⌥ sur un point en fait un angle (un glissement en tire de nouvelles
    poignées), ⌥ sur une poignée la tire seule, ⌘ sélectionne un point (⇧⌘ en ajoute un ou
    l'enlève, sans rien déplacer) et le déplace avec les autres points sélectionnés et leurs
    poignées, ou tire une poignée ; ⌘ dans le vide les désélectionne. Le point qu'on vient de poser
    et ceux qu'on a sélectionnés sont pleins ; Suppr les
    supprime en un pas d'annulation, leurs voisins rejoints, un sous-tracé resté sans segment avec
    eux. Sans tracé actif, la plume montre et modifie le contour du calque de forme actif : ses
    points se déplacent, s'ajoutent et se suppriment de même, et une forme simple (rectangle,
    ellipse…) devient alors une forme de tracé, son masque lié restant où il est ; un clic loin du
    contour commence un tracé. Le
    curseur de la plume dit ce que fera le clic (* commencer, + ajouter, − supprimer,
    ○ fermer, / reprendre, ^ convertir). Le tracé actif reste affiché sous les autres outils, ses points et
    poignées sous la plume ; la barre d'options règle le pinceau dont on le trace ;
  - **Texte** : T ; un clic pose une ligne, un glissement une zone, et on tape aussitôt sur
    l'image ; Échap ou un clic ailleurs termine. ⇧T le **Texte sur tracé** : tous les tracés
    s'affichent, un clic près de l'un y pose un texte qui suit sa courbe, tapé aussitôt (la courbe
    le dessine pendant la frappe) ; ce qui dépasse du tracé n'est pas dessiné. Le panneau Texte
    règle son départ le long du tracé et son côté (au-dessus, ou en dessous et lu dans l'autre
    sens) ; le texte garde une copie du tracé ;
  - E la **Gomme** (en pixels entiers, comme le crayon ; vers la transparence ; sur un masque, elle peint le gris de la couleur
    d'arrière-plan, et sur un calque à transparence verrouillée la couleur d'arrière-plan, là où
    il y a de la matière, sans toucher à la transparence ; la commande Effacer fait de même) ;
    S le **Tampon de duplication** : ⌥-clic choisit d'où copier (une croix le marque), puis un
    trait reproduit sous le pinceau (taille, dureté, opacité) les pixels du calque actif pris à ce
    décalage, ou les gris de son masque quand on peint le masque. La source est lue telle qu'elle
    était à l'appui : un trait qui repasse sur sa propre source ne recopie pas ce qu'il vient de
    poser, et ne se répète pas. Chaque pixel garde ce que sa source tenait quand le pinceau est
    passé dessus pour la dernière fois. Le décalage fixé au premier trait
    reste pour les suivants jusqu'au prochain ⌥-clic ; sans source, rien n'est peint et le journal
    le dit. Dans le même bouton, J le **Correcteur localisé** : un clic sur une poussière, une tache
    ou un petit défaut le fait disparaître, un trait suit une rayure ; chaque touche du pinceau
    (taille, dureté) remplit ce qu'elle couvre avec ce qui l'entoure — la couleur et la lumière de
    l'anneau de pixels juste autour, le grain de l'endroit voisin qui lui ressemble le plus, pris
    parmi huit autour d'elle et gardé pour tout le trait —, sans source à choisir. Prendre une
    taille un peu plus grande que le défaut ; ⇧J le **Correcteur** : comme le tampon, ⌥-clic choisit
    d'où copier (la même source que le tampon, avec le même décalage, et la même croix), mais chaque
    touche ne prend à la source que son grain — texture, détails — et garde la lumière et la couleur
    de l'endroit réparé : pour effacer une ride, une tache sur un mur, une couture, choisir une
    source propre de même texture. Une source plus contrastée que l'endroit réparé y garde son
    contraste. La source est lue telle qu'elle était à l'appui : une source sur le chemin du trait
    ne recopie pas ce que le trait vient d'y poser. Une source trop près du bord du calque, où le
    pinceau et l'anneau de pixels autour sortiraient de ses pixels au premier point, est refusée, et
    le journal dit de la déplacer. Les deux corrigent sur place, touche après touche, comme le
    flou : repasser corrige encore. Le long d'un trait, chaque touche ignore ce qui est juste devant
    elle (la suite de la rayure qu'on suit), et le correcteur localisé ne prend jamais son grain
    devant lui sur le trait ; à la fin du trait (relâchement, changement d'outil), la première
    touche, qui ne savait pas encore où allait le trait, est reprise avec tout son entourage. Ils
    n'ont pas d'opacité ; ils restent dans la sélection (et s'estompent le long d'un bord adouci),
    corrigent les gris du masque quand on peint le masque, et respectent le verrou de transparence ;
    **Flou et netteté** : R le **Flou**, ⇧R la **Netteté** :
    un trait adoucit, ou accentue, sous le pinceau (taille, dureté, **intensité** 0 à 1, le
    poids de chaque touche) les pixels du calque actif, ou les gris de son masque quand on peint
    le masque. Chaque touche reprend les pixels tels qu'ils sont : repasser au même endroit, dans
    le même trait ou non, floute ou accentue encore. Le flou adoucit aussi la transparence : le
    bord d'un détourage devient flou ; **Remplissage** : G le **Pot de peinture** (remplit
    le calque, ou la sélection), ⇧G le **Dégradé** (un glissement couvre le calque, ou la sélection, du premier
    plan au départ à l'arrière-plan à l'arrivée, à l'opacité du pinceau ; ⇧ pendant le
    glissement le tient à 45°. La barre d'options choisit **linéaire**, **radial** (des cercles
    autour du départ), **angulaire** (un tour dans le sens inverse des aiguilles d'une montre),
    **réfléchi** (en miroir des deux côtés du départ) ou **losange**, et le bouton **Inverser**,
    enfoncé, échange les deux couleurs) ; I la **Pipette** (prend la couleur sous le pointeur ; avec ⌥,
    celle d'arrière-plan).
  - En bas de la colonne, les **couleurs** comme dans Photoshop : le premier plan devant
    l'arrière-plan, un clic sur un carré ouvre le sélecteur (sa bulle donne la valeur) ; en
    dessous, les deux petits carrés remettent noir sur blanc (D) et la double flèche les échange
    (X). Le pinceau, le crayon, les formes, le texte et le pot peignent avec le premier
    plan ; le dégradé va du premier plan à l'arrière-plan.
    La barre d'options, à côté de la colonne (et après elle quand la colonne passe sur deux), porte
    les modes de l'outil armé puis, après un filet, son menu **Réglages de l'outil**, qui lit ses
    valeurs comme les champs de Détails (« 24 px · 0,8 · 1 ») ; chaque ligne a son retour à la
    valeur par défaut. Elle disparaît quand l'outil n'a rien à régler ; [ et ] changent la taille. Un trait du pinceau, du crayon, de la gomme ou du tampon ne dépasse
    jamais son opacité, même là où il repasse sur lui-même ou quand la main ralentit ; une
    opacité changée pendant le trait vaut pour la suite, comme l'intensité du flou et de la
    netteté. Les touches sont espacées d'un quart de la taille, quelle que soit la vitesse.
- **Tracés** (Détails › Tracés, tant que la plume ou le texte sur tracé est armé, ou qu'un tracé
  existe) : le **tracé actif** (celui que la plume prolonge ; « Aucun », le prochain clic en
  commence un), son nom, et ses opérations : nouveau tracé, **sélection** de son intérieur (un
  sous-tracé dans un autre y fait un trou ; nette comme le lasso et comme le remplissage du
  tracé, Image › Modifier la sélection l'adoucit ensuite), **remplir** à la couleur de premier
  plan (dans la sélection s'il y en a une, fondu le long d'un bord adouci), **contour** au
  pinceau de la barre d'options (même règle), **forme** (un calque de forme rempli, dont la couleur et le contour se règlent ensuite
  dans Détails comme ceux de toute forme), supprimer. Chacune grisée dit pourquoi ; chaque
  modification est une étape d'annulation, choisir le tracé actif n'en est pas une. Les tracés et
  les tranches partent dans le `.ora` et suivent un recadrage, une rotation et la taille de
  l'image.
- **Bords** : ce qui dépasse de l'image reste dans son calque (on peut le ramener) mais ne
  s'affiche pas et ne part pas dans le PNG ; le cadre de transformation, lui, peut dépasser.
- **Panneaux** : à droite **Calques** au-dessus de **Détails**. Calques liste la pile, le haut en
  premier : un clic active, l'œil masque, un glisser réordonne ou range dans un groupe, un
  double-clic renomme, le cadenas verrouille ; le clic droit et la ligne de titre ajoutent,
  suppriment, dupliquent, groupent, fusionnent, aplatissent, ajoutent un réglage ; « Tout replier
  / Tout déplier » plie ou ouvre d'un coup tous les groupes et les réglages rangés sous les
  calques. La recherche, sous le titre, ne garde que les calques dont le nom contient les lettres
  tapées (majuscules ou non), avec leurs réglages et les groupes qui les tiennent, montrés ouverts
  le temps de la recherche sans que la pile change — la recherche de l'Outliner fait de même pour
  un acteur rangé dans un groupe replié ; un glisser y range un calque dans un groupe,
  mais ne le place pas entre deux lignes, qui ne sont plus ses voisines.
- **Verrous** (Détails › Verrous) : **Pixels** empêche de peindre sur le calque ; **Position**
  empêche de le déplacer ; **Transparence** (« Verrouiller les pixels transparents » de
  Photoshop) laisse peindre mais chaque pixel garde sa transparence : le pinceau, le crayon, le
  pot, le dégradé, le tampon, les correcteurs, le flou et la netteté, à la main comme par un agent, ne changent
  que la couleur là où le calque a déjà de la matière, et rien là où il est transparent ; la gomme
  et Effacer y posent la couleur d'arrière-plan. Chaque geste reste une étape d'annulation.
- **Plusieurs calques** : comme dans l'Outliner, ⌘-clic ajoute ou retire un calque, ⇧-clic prend
  tout l'intervalle, ⇧ + flèche l'étend depuis le calque choisi en premier, même après avoir
  descendu le focus sans ⇧ ; ⌘A dans Calques les prend tous (Image › Sélectionner tous
  les calques ; sur la toile, ⌘A sélectionne les pixels). Le dernier cliqué est le calque actif,
  marqué en gras : Détails et le pinceau agissent sur lui. Supprimer (⌫), Dupliquer (⌘D), Grouper
  (⌘G, à la place du plus haut, d'où qu'ils viennent), Dégrouper (⇧⌘G), Fusionner (⌘E : plusieurs
  calques deviennent un seul, à la place et sous le nom du plus haut ; un seul descend dans celui du
  dessous ; un calque qui ne se voit pas — masqué, ou dans un groupe masqué — n'entre jamais dans
  une fusion : choisi avec d'autres, il reste où il est, tel qu'il est ; un calque écrêté fusionné
  dans sa base y reste découpé comme on le voyait ; le calque du dessous garde son aspect, son
  masque et son opacité passés dans ses pixels, et ressort à 100 % sans masque — ⌘Z lui rend son
  masque tel qu'il était ; dans un autre mode que Normal, aux pixels verrouillés, ou masqué sous un
  calque écrêté qui reste hors de la fusion, la fusion est refusée et le menu dit pourquoi), l'œil et le cadenas d'une ligne choisie, le glisser, l'outil Déplacer et les flèches
  agissent sur tous, chaque fois en une étape d'annulation. Détails règle la fusion et les
  opacités de tous, et dit « Valeurs multiples » quand ils diffèrent. Un calque verrouillé en
  position parmi eux bloque les flèches et l'outil Déplacer, qui disent lequel. Un calque sorti d'un
  groupe déplacé (ou mis dans un autre) reste où on le voit ; une fusion garde le masque de chaque
  calque. Choisir n'est pas une étape d'annulation. Détails montre
  l'image (sa taille) puis le calque actif (fusion, opacité, verrous, forme, position). Le panneau
  **Texte** (police, corps, interligne, approche, couleur, alignement, zone) vient devant quand
  l'outil Texte ou un calque de texte est actif.
- **Taille** : dans Détails › Image, Largeur et Hauteur changent le cadre (rien n'est mis à
  l'échelle) ; avec **Rééchantillonner**, elles changent la taille de l'image elle-même, ses
  pixels mis à l'échelle et l'autre côté suivant en proportion. Pivoter d'un quart de tour fait
  tourner les pixels sans perte, et les repères avec.
- **Fusion** : la liste de Détails porte les 24 modes que dessine la toile, dans l'ordre des
  éditeurs d'images (Obscurcir, Produit, Densité couleur +, Densité linéaire +, Éclaircir,
  Superposition, Densité couleur -, Densité linéaire -, Incrustation, les lumières, Mélange
  maximal, Différence, Exclusion, Soustraction, Division, Teinte, Saturation, Couleur,
  Luminosité). Le PNG enregistré les compose comme l'écran ; le `.ora` les garde.
- **Masques** : la section **Masque** de Détails ajoute un masque à un calque de pixels, de texte
  ou de forme (tout montrer, tout masquer, ou depuis la sélection), puis le règle : activé, lié au
  calque, peindre (le pinceau, le crayon, le pot, le dégradé peignent en gris, la gomme et
  Effacer dans le gris de la couleur d'arrière-plan, blanc par défaut : noir cache, blanc montre),
  afficher seul ; et ses opérations : inverser, appliquer (coupe les
  pixels pour de bon), supprimer. Chacune est une étape d'annulation.
- **Vignettes** : chaque ligne de Calques montre ses pixels, et son masque à côté quand il en a
  un ; elles se mettent à jour quand un trait est fini, pas à chaque touche du pinceau. Un clic
  sur la vignette du masque le fait peindre (elle s'encadre), un clic sur celle des pixels revient
  aux pixels ; ⌥-clic affiche le masque seul, ⇧-clic le désactive (la vignette est barrée).
- **Réglages** : un réglage appartient à un calque, comme un effet, et ne règle que lui (un groupe :
  tout ce qu'il compose). Le bouton **Ajouter un réglage** du titre de Calques et le menu **Image ›
  Réglages** en ajoutent un au calque sélectionné, sans calque de plus dans la pile : Exposition,
  Contraste, Saturation, Température (un seul curseur), Luminosité/Contraste, Teinte/Saturation
  (avec Coloriser), Niveaux et Courbes (sur les trois couches ensemble ou une à une), Inverser,
  Noir et blanc (la clarté de chaque famille de couleurs), Seuil, Postériser. Ils se rangent sous
  leur calque, en retrait et en gris clair — sous un groupe, juste sous lui, avant ses calques —,
  le dernier ajouté en haut, et se replient avec sa flèche ; ils
  s'appliquent de bas en haut, et un glisser parmi eux change cet ordre. Un clic sur l'un le
  choisit : Détails montre alors son **Opacité** (combien du calque réglé se pose sur le calque
  tel qu'il était) et ses réglages (sa courbe…) ; un curseur tiré est une seule étape
  d'annulation. Son œil, dans sa ligne, le coupe sans le supprimer ; la corbeille du titre ou
  Suppr le supprime. Ils suivent leur calque partout : déplacé, dupliqué, masqué, supprimé ;
  fusionné, ils passent dans ses pixels — un texte ou une forme dans lequel on fusionne devient
  un calque de pixels. Une fusion, un groupement ou un dégroupement qui changerait la façon dont
  un calque est vu (les réglages, l'opacité, le mode de fusion, le masque ou la visibilité d'un
  groupe, un ancien calque de réglage au-dessus de lui ou écrêté sur lui, la base où il est
  écrêté) est refusé ;
  un réglage masqué ne compte pas, et déplacer un calque à la main reste permis. Sans WebGL 2, ce
  qui inscrit des réglages dans des pixels (fusion, aplatissement, export, `.psd`, baguette
  magique sur un calque réglé) est refusé, le menu disant pourquoi, et la scène garde l'image
  enregistrée. Le `.ora` les garde ; le PNG
  enregistré les compose comme l'écran. Une image enregistrée avant garde ses anciens calques de
  réglage, qui règlent encore tout ce qui est dessous, se règlent comme avant et se dosent par
  leur opacité.
- **Filtres** : le menu **Filtre** applique un filtre au calque actif, ou à son masque quand on
  peint le masque, et seulement dans la sélection s'il y en a une. C'est une étape d'annulation.
  Un filtre qui a des réglages (son nom finit par « … ») ne s'applique pas tout de suite : ses
  réglages s'ouvrent en haut de **Détails**, dans une section à son nom, et chaque réglage se voit
  aussitôt sur la toile, qu'on peut toujours zoomer et déplacer (un glisser sur la toile la
  déplace, comme la main). Comme pour un recadrage, **✓** dans la barre d'options (ou ⏎) applique
  le filtre, **✕** (ou Échap) l'abandonne : le calque reprend ses pixels, la sélection reste. Le
  filtre est aussi abandonné, jamais appliqué, si l'on change d'outil, passe du masque aux pixels,
  modifie l'image (une annulation, un autre calque choisi) ou choisit un autre filtre ; changer
  d'onglet le laisse en attente sur son image, comme un cadre de recadrage. Un filtre s'ouvre sur
  ses derniers réglages. **Dernier filtre** refait le dernier filtre avec les mêmes réglages : ⌃⌥F
  sur Mac (⌃⌘F, la touche de Photoshop, met la fenêtre en plein écran et n'arrive jamais à la
  page ; ⌥⌘F est la recherche de Chrome), Ctrl+Alt+F ailleurs — les mêmes touches partout.
  Les filtres, choisis pour les textures de jeu :
  - **3D** › **Carte de normales depuis la hauteur** : le gris du calque devient une carte de
    normales, vert vers le haut comme dans glTF ; une zone plate donne #8080ff. Intensité,
    adoucissement, inverser la hauteur, sans couture (pour une texture qui se répète) ;
  - **Flou** › **Flou gaussien** (rayon), **Flou directionnel** (angle, distance), **Flou
    rectangulaire** (rayon). Au bord du calque, le bord se répète ;
  - **Bruit** › **Ajout de bruit** (quantité, uniforme ou gaussienne, monochromatique, graine),
    **Médiane** (rayon) ;
  - **Pixellisation** › **Mosaïque** (taille des cases) ;
  - **Rendu** › **Nuages** : des nuages entre le premier plan et l'arrière-plan, qui se
    raccordent sur les bords (graine) ;
  - **Renforcement** › **Accentuation** (quantité, rayon, seuil), **Netteté** (sans réglage) ;
  - **Esthétiques** › **Estampage** (angle, hauteur, quantité), **Tracé des contours** ;
  - **Divers** › **Passe-haut** (rayon), **Décalage** (horizontal, vertical, bords) : décalée de
    moitié, ce qu'il propose d'abord, une texture montre ses coutures au milieu, où on les efface.

  Un filtre est grisé là où on ne peut pas peindre (pixels verrouillés, texte, forme, groupe,
  calque de réglage), et sa bulle dit quoi faire ; la carte de normales l'est aussi sur un masque.
  Sur un calque à transparence verrouillée, les couleurs changent et chaque pixel garde sa
  transparence.

- **Styles de calque** : un calque de pixels, de texte ou de forme porte les effets de Photoshop,
  dessinés autour et par-dessus ses pixels sans les toucher : **Ombre portée** et **Ombre interne**
  (couleur, opacité, angle d'où vient la lumière — 120°, d'en haut à gauche, par défaut —,
  distance, grossi ou maigri, taille), **Lueur externe** (couleur, opacité, grossi, taille),
  **Lueur interne** (la même, partant du bord ou du centre), **Contour** (taille, à l'extérieur, à
  l'intérieur ou au centre du bord, couleur, opacité) et **Incrustation couleur** (couleur, mode de
  fusion, opacité). Le bouton **Ajouter un style** du titre de Calques et le menu **Image › Styles
  de calque** en ajoutent un au calque sélectionné ; le menu les efface aussi tous. Comme les
  réglages, ils se rangent sous leur calque, en retrait et en gris clair, au-dessus de ses
  réglages et dans l'ordre de Photoshop (contour, ombre interne, lueur interne, incrustation,
  lueur externe, ombre portée), et se replient avec sa flèche ; leur ordre est fixe. Un clic sur
  l'un le choisit : Détails montre alors ses réglages, un curseur tiré étant une seule étape
  d'annulation. Son œil, dans sa ligne, l'éteint en gardant ses réglages (la ligne est barrée) ;
  la corbeille du titre ou Suppr le retire. Le style ajouté est choisi d'office. Ils se dessinent
  sur les pixels du calque une fois ses réglages appliqués (un contour garde sa couleur sous un
  Négatif), découpés par son masque, en direct pendant qu'on peint ou qu'on tire un curseur ; sous
  le calque l'ombre portée puis la lueur externe, sur ses pixels l'incrustation, la lueur interne,
  l'ombre interne puis le contour ; l'ombre portée et la lueur externe ne passent pas sous le
  calque. La fusion et l'opacité du calque s'appliquent au tout, l'**opacité du fond** à ses
  pixels seuls (à 0, il ne reste que les effets). Sa vignette montre les pixels seuls, comme dans
  Photoshop. Le PNG enregistré, l'aperçu dans la scène et les exports les dessinent ; le `.ora` les
  garde, et l'image se rouvre avec ; un `.psd` reçoit le calque stylé déjà dessiné, effets
  compris. Fusionner un calque stylé dans celui du dessous y peint ses effets ; Aplatir aussi.
  Fusionner dans un calque stylé y inscrit d'abord ses propres effets, qui ne s'ajoutent donc pas
  autour de ce qu'on y fusionne : c'est exact tant que ce calque n'est ni déplacé, ni tourné, ni
  mis à l'échelle (lui et ses groupes) ; sinon la fusion est refusée, sa bulle disant de le
  remettre en place ou de retirer ses styles. Sans WebGL 2, les styles ne s'inscrivent pas dans des
  pixels (fusion, aplatissement, export), le menu disant pourquoi. Taille de l'image (Image ›
  Moitié, Double) met leurs tailles et distances à l'échelle avec les pixels. Pendant qu'on tape un
  texte, ses effets se cachent et reviennent quand on valide.
- **Exporter** : Fichier › **Exporter l'image** écrit, à côté de l'image et sous un nom libre (rien
  n'est écrasé), un PNG, un JPEG (100, 90 ou 70 %, le transparent sur blanc), un WebP (90 ou
  70 %) ou un `.psd` Photoshop avec ses calques (nom, opacité, fusion, visibilité, écrêtage, le
  masque déjà appliqué, ses réglages pris dans ses pixels ; les groupes dépliés). Un `.psd` ne
  garde ni les réglages d'un groupe ni un ancien calque de réglage : ils ne sont que dans l'image
  composée, et le journal le dit. **Tranches et atlas** écrit les tranches (voir la Découpe).
  L'image et son enregistrement ne changent pas.
- **Menus** : le menu **Image** porte tous les outils, Nouveau calque, Placer une image…,
  **Rotation et symétrie**
  (pivoter de 90° à gauche ou à droite, de 180°, symétrie de l'image ou des calques choisis),
  **Taille de l'image** (50 %, 200 %), Sélectionner tous les calques, Fusionner les calques (⌘E),
  Aplatir, Inverser la sélection, **Modifier la sélection**, Remplir, Effacer, Décaler, Appliquer et Abandonner le
  recadrage, Effacer les repères ; une ligne qui ne peut pas agir (remplir un calque verrouillé,
  un texte ou un groupe, aplatir un seul calque simple…) est grisée et dit pourquoi, et sa touche
  ne fait rien. Les touches simples (lettres, flèches) agissent sur l'image depuis n'importe où,
  comme celles du niveau depuis l'Outliner, sauf dans un champ qui s'en sert (texte, liste,
  flèches d'un curseur) ; les flèches de Calques parcourent la liste et ne déplacent jamais le
  calque. **Fenêtre** porte le zoom et l'affichage : Règles (⌘R), Repères (⌘;), Magnétisme (⇧⌘;), Grille
  de pixels (⌘', visible une fois assez agrandi). Édition › Dupliquer (⌘D), Grouper (⌘G),
  Dégrouper (⇧⌘G) et Supprimer agissent sur les calques choisis ; Annuler est grisé tant qu'il n'y
  a rien à annuler (dans tout onglet qui garde son propre historique), Supprimer sur le dernier
  calque. Pendant que l'image s'ouvre ou qu'un texte se tape, ce qui changerait les calques — le
  menu Image, ces lignes d'Édition, les boutons et les menus de Calques — attend et le dit ; le zoom
  et l'affichage répondent toujours (⌘= zoome l'image, pas la page).
- **Vue** : la molette fait défiler, ⌘ + molette ou un pincement zoome, ⌘= ⌘- ⌘0 (ajuster) ⌘1
  (taille réelle). Une règle tirée pose un repère ; relâché sur sa règle, il disparaît.
- **⌘Z / ⇧⌘Z** annulent et rétablissent dans l'image, une étape par opération, pixels compris ;
  l'historique d'annulation la suit quand son onglet est devant. La sélection n'est pas une étape.
  Une étape dont les pixels gardés ne sont plus là (au-delà de la mémoire gardée pour annuler) ne
  peut plus être annulée ni rétablie : elle quitte l'historique avec les étapes qu'elle met hors
  d'atteinte, l'image reste telle qu'on la voit, et le journal le dit.
- **⌘S** réécrit un `.png` ; une autre image est enregistrée en PNG du même nom à côté (la source
  ne change pas), et l'onglet passe sur ce PNG — le journal le dit ; ce qui utilisait la source
  dans le projet (scènes, matières, ciels) utilise alors ce PNG, et le journal compte les fichiers
  réécrits. Ce qu'un PNG ne garde pas (plusieurs calques, un calque déplacé, masqué ou stylé, des
  repères) part aussi dans un `<nom>.ora` (OpenRaster) à côté du PNG, qui se rouvre avec lui tant
  que le PNG n'a pas été repeint ailleurs. Ce `.ora` suit le PNG quand on le renomme, le déplace, le
  copie, le jette ou le restaure, et disparaît quand l'image redevient un seul calque simple ; un
  `.ora` d'une autre image qui attend déjà à l'arrivée bloque le geste plutôt que d'y laisser les
  calques.
- **Dans la scène, en direct** : ce que l'on peint s'affiche sur ce qui porte l'image — la carte
  d'un maillage, une image d'un fichier de matière, le sol d'un terrain, un ciel — un quart de
  seconde après chaque étape (un trait, une annulation, un calque masqué), sans enregistrer. Après
  ⌘S, c'est le fichier qui parle ; abandonner les retouches remet le fichier à l'écran. Une image
  écrite d'ailleurs (un agent, un import) s'affiche aussi aussitôt.
- **Retoucher un ciel HDR (`.hdr`, `.exr`)** : un panorama équirectangulaire à haute dynamique
  s'ouvre dans l'éditeur d'images comme une autre image (double-clic hors de `Skyboxes/`, **Afficher
  l'image** dessous, `image.open` pour une IA), mais en flottants : sa lumière est linéaire et va
  au-delà de 1 (un soleil vaut des milliers). Un `.hdr` est tenu en flottants 32 bits, un `.exr` en
  16 bits quand tous ses canaux le sont, en 32 bits sinon. Détails › **Lumière** dit la profondeur et règle ce que
  montre l'écran : l'**Exposition** (en IL : chaque cran double la lumière montrée, en dessous de 0
  pour voir le détail d'un soleil) et la **Courbe de tons** (Couper : blanc au-delà de 1 ; Reinhard ;
  ACES, la courbe d'une pellicule). L'écran seul change : aucun pixel ne bouge, et ⌘S écrit la
  lumière telle qu'elle est. Pour changer la lumière elle-même, ajoutez un réglage **Exposition** au
  calque (une multiplication de la lumière). La pipette donne la couleur de premier plan (coupée à 1)
  et, dans Détails › Lumière, la **Lumière prélevée** (rouge, vert, bleu, au-delà de 1 gardés) ; elle
  lit ce que le calque montre, l'aperçu d'un filtre compris, et sur un masque son gris. Un masque
  **affiché seul** montre ses gris tels quels, sans exposition ni courbe.
  Pinceau, crayon, gomme, tampon (il recopie un soleil tel quel), correcteurs (la lumière au-delà de
  1 gardée), flou, netteté, pot de peinture, dégradé, remplissage d'un tracé, sélections,
  recadrage, taille, rotation, texte, formes, styles de calque et calques travaillent en
  flottants ; une couleur choisie est posée en lumière linéaire, si bien qu'elle s'affiche telle
  quelle à une exposition de 0 (les couleurs les plus sombres, sous 1/255 une fois linéaires,
  donnent du noir), et une image ordinaire placée dessus garde les couleurs qu'elle montre. Un
  texte (panneau Texte) et une forme (Détails › Forme) y ont une **Intensité** en IL, de -10 à 10 :
  leur lumière multipliée par 2 à chaque cran, au-delà du blanc au-dessus de 0, comme un soleil
  ou un néon ; une image en octets ne montre pas ce champ.
  Ce qui lit des tons entre 0 et 1 couperait la lumière au-delà de 1 et est grisé, la bulle disant
  pourquoi : les réglages Niveaux, Courbes, Inverser, Postériser, Seuil, Teinte/Saturation et Noir
  et blanc ; les filtres autres que les flous, la mosaïque et le décalage ; les modes de fusion
  autres que Normal, Produit, Obscurcir, Éclaircir, Différence et Soustraction (les autres sont
  grisés), pour un calque comme pour un style — un style arrivé avec l'un d'eux, dans un `.exr`,
  s'éteint et se rallume librement ; l'export en PNG, JPEG, WebP et PSD. **⌘S** réécrit le fichier
  dans son format (un `.hdr` en RGBE, un `.exr` en OpenEXR compressé tel qu'il a été lu : mêmes
  canaux, chacun dans son type, même fenêtre ; les canaux que l'éditeur ne lit pas, une profondeur
  par exemple, ne sont pas gardés et le journal les nomme) ; ses calques y sont fusionnés, ce que le
  journal dit, car ni l'un ni l'autre ne garde de calques, et ses tracés et ses tranches n'y sont
  pas gardés, ce que le journal dit aussi : ils restent dans l'onglet tant qu'il est ouvert. C'est
  l'image qui décide, pas son nom : un ciel renommé en `.png`, ou une image ordinaire renommée en
  `.hdr`, refuse d'être enregistré en disant pourquoi ; redonnez-lui un nom de sa sorte. L'écriture
  se fait en arrière-plan : la page ne gèle pas, même pour un ciel en `.exr`. Une image en flottants
  pèse deux ou quatre fois une image ordinaire (32 Mio par calque pour un ciel de 2048 × 1024 en 32
  bits) : la mémoire gardée pour annuler la compte ainsi, et tient donc moins de traits. Le ciel qui
  porte l'image — celui de la scène, ou l'onglet du ciel — suit chaque retouche en direct, avant
  tout enregistrement : sa lumière au-delà de 1 éclaire la scène, et le fond du ciel la montre
  coupée au blanc (`ecarts-moteur.md`). Une image qu'aucun ciel ne porte ne coûte rien tant qu'elle
  n'est pas enregistrée. Sur une carte graphique sans flottants (WebGL 2 et ses tampons flottants),
  l'image s'affiche coupée à 1, mais rien n'y est peint ni enregistré, et le journal le dit ; sans
  mélange de flottants 32 bits, elle est tenue en 16 bits. Des pixels effacés jusqu'à la
  transparence ajoutent un canal alpha à un `.exr` qui n'en avait pas ; un `.hdr` n'en tient pas, et
  le journal dit que la transparence est perdue. Les modes de fusion qui couperaient la lumière sont
  grisés dans Détails, ceux d'un calque comme celui d'un style, la bulle disant pourquoi.
- **Nouvelle image** : Fichier › Nouveau, le **+** du Navigateur de contenu dans le dossier des
  images, ou le menu clic droit d'un emplacement de texture (« Nouvelle image ») ou de la source
  d'un ciel (« Nouvelle image de ciel ») : une image vierge d'un format de départ — texture
  1024², transparente, ciel 2:1 (2048 × 1024), écran, icône, tailles 512 et 2048, et les cartes
  neutres d'une matière (normale #8080ff, rugosité grise, masque noir). Depuis un emplacement, elle
  y est posée et s'ouvre aussitôt dans l'éditeur.
- Renommer ou déplacer une image ouverte garde ses retouches, son historique et sa vue. Fermer un
  onglet modifié demande d'enregistrer.
- **Retouches par IA** (menu Image › Retouches par IA, avec une clé Scenario) : cinq retouches
  qu'un modèle cloud fait de l'image ouverte, comme dans AI Desktop Studio.
  - **Régénérer la sélection** : le modèle de retouche interne (inpaint) repeint la sélection. La
    sélection devient le masque : blanc repeint, noir gardé, et le contour progressif reste en gris.
  - **Étendre l'image…** : une fenêtre demande de combien de pixels grandit chaque côté et montre la
    taille d'arrivée. Le modèle d'extension (outpaint) reçoit l'image et le masque de la bordure,
    puis le cadre grandit (une étape d'annulation, la nouvelle bordure transparente). Si une étape
    échoue, ou si l'image a changé de taille pendant la préparation, l'image reste comme elle était
    et le journal le dit.
  - **Détourer**, **Agrandir les pixels** (×2, ×4 ou ce que le modèle propose) et **Vectoriser**
    (redessiné en aplats, rendu en pixels) : l'image aplatie, sans masque.

  Une retouche **prépare**, elle ne lance rien : elle écrit l'image aplatie (et le masque) dans
  `.ai/` à la racine du projet, un dossier de l'éditeur que le Content Browser ne montre pas, puis
  ouvre le panneau Génération sur l'opération de la retouche, le modèle choisi pour elle et ces
  fichiers dans ses champs (visibles dans sa section Sources). Rien n'est facturé avant
  **Générer**. Sans modèle choisi pour cette opération, le panneau s'ouvre sur son sélecteur de
  modèle, les fichiers en attente : l'éditeur n'en choisit jamais un à votre place. Agrandir,
  Détourer et Vectoriser sont la famille **Retouche d'image**, que la ligne Famille ne liste pas :
  elle ne s'affiche que le temps d'une retouche.

  Le résultat revient toujours en **nouveau calque** au-dessus du calque actif, nommé d'après la
  retouche (« Régénération », « Extension »…) ; il ne remplace aucun pixel et un ⌘Z l'enlève.
  Plusieurs images rendues font plusieurs calques, numérotés. Plus petit ou plus grand que l'image,
  le résultat est étiré pour la couvrir exactement ; Agrandir fait d'abord prendre à l'image la
  taille du résultat, dans la même étape — 2048 pixels de côté au plus : un résultat plus grand
  est réduit à la plus grande taille qui tient, et le journal le dit. Une image qui a déjà 2048
  pixels sur un côté ne peut plus être agrandie : la ligne est grisée, et sa bulle dit pourquoi. Le
  calque de Régénérer reçoit en masque la sélection d'au moment de la préparation, contour
  progressif compris : ce que le modèle a changé hors d'elle ne se voit pas, même si la sélection a
  changé depuis. Si l'image a changé de taille pendant le travail
  (Étendre annulé, un recadrage), le résultat n'est pas étiré : il est posé à la taille et à la
  place qu'il avait, et le journal le dit. Les fichiers de `.ai/` d'une retouche sont effacés
  quand son travail se termine, réussi ou non ; ceux d'une retouche jamais envoyée le sont à
  l'ouverture du projet, après un jour. Ni le jeu exporté ni le zip du projet ne les emportent. Une
  image fermée entre-temps ne reçoit rien : le résultat reste dans `Images/` et le journal le dit.
  Grisées, ces lignes disent pourquoi : pas de clé, une image en flottants (.hdr, .exr : les modèles
  prennent et rendent des octets), pas de sélection pour Régénérer.
- Avec une image au premier plan, la section **Sources** du panneau Génération a une ligne **Image
  ouverte** : Aucune, **L'image entière** (aplatie, telle qu'elle s'affiche) ou **Le calque actif**
  seul, pour une image vers image, une référence ou un guidage. Elle est reprise au moment de
  Générer, et le résultat revient en calque de cette image, comme une retouche.
- Un agent fait de même par les actions `image.*` : ouvrir, créer, lire (`image.get`), outils
  (`image.setTool`), traits (`image.paintStroke`, `image.erase`, `image.cloneStroke` : une source
  et des points, le premier point reçoit ce qui est à la source ; `image.healStroke` : une source et
  des points, comme le tampon, le grain de la source à la lumière de l'endroit ;
  `image.spotHealStroke` : des points seuls, chaque défaut rempli par ce qui l'entoure ; `image.blurStroke`,
  `image.sharpenStroke` : des points et une intensité `strength`, 0 à 1), calques (`image.addLayer`,
  `removeLayer`, `duplicateLayer`, `renameLayer`, `moveLayer`, `setLayer`,
  `mergeDown`, `flatten`, `groupLayers`, `ungroupLayer`, `selectLayers` ; `layerIds` pour
  plusieurs, les calques choisis par défaut, `selectedLayerIds` dans `image.get`), sélection
  (`image.select`, `selectColor` avec `antiAlias` et `sampleAll`, `quickSelect`, `selectAll`,
  `deselect` — qui ne fait que désélectionner : un filtre ou un recadrage en attente le reste —,
  `invertSelection`, `moveSelection`, `modifySelection`, `growSelection` ;
  `softSelection` dans `image.get` dit si la sélection est adoucie), couleurs (`image.setColors`, `swapColors`,
  `resetColors`), dessin (`image.fill`, `gradient`, `pickColor` — qui rend aussi `light`, la lumière d'une image en flottants —, `nudge`,
  `addText`, `setText`, `addShape`, `setShape` ; `gradient` prend `kind` et `reverse`), cadre (`image.crop`, `cancelCrop`,
  `resizeCanvas`, `clearGuides`), masques (`image.addMask`, `setMask`, `invertMask`,
  `applyMask`, `deleteMask`), réglages d’un calque (`image.addAdjustment`, `setAdjustment`,
  `removeAdjustment`, `moveAdjustment`, `selectAdjustment`), vue (`image.zoom`, `setView` ; `exposure` et `toneMap` pour une image en flottants), rotation, symétrie et taille (`image.rotate`, `flip`,
  `resizeImage`), tracés (`image.addPath`, `setPath` — points et poignées en pixels de l'image —,
  `removePath`, `selectPath`, `pathToSelection`, `fillPath`, `strokePath`, `pathToShape`,
  `addTextOnPath`, `endSubpath` comme Échap sous la plume, `removeAnchors` comme Suppr et
  `moveAnchors` comme ⌘ sous la plume — sur un tracé ou le contour d'un calque de forme
  (`layerId`) —, `paths` et `activePath` dans
  `image.get`), image placée (`image.placeImage`),
  tranches (`image.addSlice`, `setSlice`, `removeSlice`, `selectSlice`, `exportSlices`),
  styles de calque (`image.setLayerStyle` : un style ajouté ou réglé, chaque
  réglage avec son intervalle et sa valeur par défaut, le style ajouté choisi ;
  `image.removeLayerStyle` : le style nommé, sinon celui choisi, ou tous avec `all` ;
  `image.selectLayerStyle` le choisit comme un clic sur sa ligne ; `image.get` rend les styles
  de chaque calque), filtres (`image.applyFilter` : le filtre et ses réglages, chacun à son défaut
  quand il manque, ou sans filtre celui en cours de réglage ; `repeatFilter` ; `showFilter` le
  règle comme une personne, `setFilter` change ses réglages, `cancelFilter` l'abandonne),
  `image.undo`, `image.redo`, `image.save`, export (`image.exportPng`,
  `exportJpeg`, `exportWebp`, `exportPsd`), retouches par IA (`image.prepareAiEdit` : `edit` et,
  pour `extend`, `margins` ; `generator.usePicture` pour l'image ouverte comme source ; puis
  `generator.submit`, la seule action qui dépense). Il ferme l'onglet par `editor.closeDocument`, comme
  la croix ; modifié, il doit dire `saveFirst` ou `discardUnsaved`, sinon l'onglet reste ouvert.

## Les sons

- Un son du projet (dossier **Audio**) s'ouvre d'un double-clic dans l'**éditeur de prise** : son
  onde, Lire, Rogner, Fondu d'entrée et de sortie, Normaliser, Couper les silences, A/B, le vumètre
  et le spectre. **Appliquer** réécrit un `.wav` ; **Enregistrer comme nouveau** en écrit une copie.
- **Placer des acteurs › Audio** (ou **Acteur › Son ambiant**, ou un son glissé dans le viewport)
  pose un **Son ambiant** : **Détails** choisit le fichier, et ses réglages s'activent : sa lecture
  (volume, boucle, démarrage auto, classe de son, hauteur, fondu, départ), sa distance (forme, rayon,
  portée, courbe), tracée en orange autour de lui quand il est sélectionné, l'absorption de l'air et
  les obstacles. Un **Volume audio** donne une réverbération à la caméra qui y entre et étouffe les
  sons de l'autre côté de ses murs ; décoché, sa priorité, sa réverbération et ses murs sont grisés.
- La vue reste muette pendant l'édition : **Fenêtre › Son en temps réel** fait entendre la scène
  depuis sa caméra. Le mode Jeu et le jeu exporté jouent leurs sons, entendus depuis la caméra du
  jeu, tant que le module Audio est allumé (**Édition › Modules…**) : éteint, rien ne s'entend nulle
  part.
- **Paramètres du projet › Audio** règle les classes de son (Master, Musique, Effets sonores,
  Voix) : leur volume, et combien de leurs sons jouent à la fois. Un son de l'éditeur de séquences a aussi sa
  classe. En jeu, un script joue et règle les sons (`game.sound`, `game.playSound`, `game.audio`,
  voir `scripts.md`). L'audit est dans `audit-audio.md`, les limites du moteur dans
  `ecarts-moteur.md`, « Son ».

## Régler le moteur

- **Détails › Moteur (avancé)** : chaque champ du moteur pour l'objet, son matériau, sa lumière
  et son corps physique, avec recherche.
- **Détails, sans sélection › Ciel** (les nuages ont besoin de l'atmosphère : sans elle, leur
  interrupteur est grisé) : le module de ciel du moteur, en direct. Il comprend l'atmosphère, le
  soleil, la lumière du ciel, le brouillard de hauteur et les nuages, chaque partie avec tous ses
  champs. L'interrupteur de chaque partie est dans la ligne de titre de sa section : on voit ce qui
  est allumé sans rien déplier, et un clic l'allume ou l'éteint sans ouvrir la section.
- **Fenêtre › Qualité du rendu** : les réglages d'évolutivité, dans un panneau à droite.
  Le préréglage (et « Mesurer le GPU », le mode Auto), la résolution (mode, échelle,
  dynamique, et la taille réellement calculée), les sept groupes, et les statistiques du moteur.
  Chaque ligne explique dans son infobulle ce qu'elle change et ce qu'elle coûte.
- **Édition › Paramètres du projet** (Cmd+,) : la qualité (préréglages et groupes), toutes les
  familles de rendu (ombres, éclairage global, reflets, post-traitement, streaming…), la
  physique, le débogage, les options du compilateur et l'éditeur. Chaque réglage existe à deux
  portées : le projet, ou la scène seule, qui prend le pas sur le projet.

## Les modules

Les grandes fonctions du moteur sont des **modules**, que l'on allume ou éteint pour tout le
projet : **Édition › Modules…**. La fenêtre les liste avec une phrase qui dit ce que chacun fait,
ce qu'il demande et ce qui le demande, et un interrupteur ; une recherche filtre la liste. Le
moteur en liste aujourd'hui cinq : le ciel, les statistiques, la physique, les particules et le
paysage. L'éditeur est déjà prêt pour quatre autres, l'animation, l'audio, les effets d'image et le
feuillage, qui s'ajouteront à la fenêtre dès que le moteur les listera : les paragraphes qui les
concernent ci-dessous décrivent ce qui se passera alors.

- **Éteindre un module** que le projet utilise pose d'abord la question, et dit ce qui l'utilise
  (par exemple « 3 corps, 1 contrainte ») et les modules allumés qui en dépendent, qui s'éteignent
  avec lui. Si un onglet de ce module porte un travail non enregistré, il est enregistré avant
  d'être fermé.
- **Rien n'est supprimé.** Ce que le projet contient du module reste dans les fichiers ; il ne
  joue plus et n'est plus montré. Le module éteint ne tourne ni dans la vue, ni dans les aperçus, ni
  en jeu dans l'éditeur, ni dans le jeu exporté, qui ne va pas non plus chercher son code et dont l'archive n'emporte pas
  les fichiers du moteur que seuls les modules éteints demandent. Seuls
  les instruments de l'éditeur gardent leur ciel d'atelier : les vignettes et l'aperçu d'un
  matériau ; les vignettes gardent aussi les particules, si bien que celle d'un fichier de
  particules se dessine toujours.
- **Ce qui disparaît** : les panneaux, lignes de menu, sections de Détails, éléments de Placer des
  acteurs, pages de réglages et réglages du Mode de jeu qui ne servent qu'à ce module. Ouvrir un
  fichier du module (une ressource physique, par exemple) ou une de ses pages de réglages dit qu'il
  est éteint et propose d'ouvrir la fenêtre Modules. Les acteurs du module restent dans la scène.
- **Le rallumer** : le même interrupteur. Les modules qu'il demande se rallument avec lui, et tout
  ce que le projet en contenait revient tel quel. Les onglets qui avaient été fermés ne se
  rouvrent pas.
- Ce choix est enregistré dans le projet. Cmd+Z ne le défait pas.
- **Le ciel éteint** : Détails de la scène ne montre plus que la couleur de fond (ni choix du fond,
  ni ciel accroché, ni parties du ciel) ; les lignes de Détails qui lisent le ciel, la page de
  réglages Rendu › Ciel, le document ciel (Nouveau, Fichier › Nouveau fichier, « + » du Navigateur
  de contenu ; ses onglets se ferment), Fichier › Exporter le ciel et Fenêtre › Afficher ›
  Brouillard disparaissent. Une ligne ailleurs qui attend une partie du ciel dit que le module Ciel est
  éteint. Le Navigateur de contenu n'offre plus « Envoyer vers » un ciel, et un double-clic sur une
  image du dossier des ciels l'ouvre comme une image. Éteindre le ciel pose d'abord la question :
  les scènes sous un ciel, celles qui ont un ciel accroché, les fichiers ciel.
- **Les statistiques éteintes** : la ligne Fenêtre › Afficher › Statistiques du moteur, les
  réglages Debug « Statistiques du moteur » et « Profilage des images », et la section Diagnostic
  du panneau Qualité disparaissent. Les chiffres de l'en-tête restent, en texte, sans interrupteur.
- **Les particules éteintes** : l'acteur Effet de particules n'est plus offert (Placer des acteurs,
  menus d'ajout, Détails) et aucun effet ne se joue dans la vue. Le système de particules (le
  fichier) ne s'ouvre plus, ses onglets se ferment, et Nouveau, Fichier › Nouveau fichier et le
  « + » du Navigateur de contenu ne l'offrent plus ; la Bibliothèque ne propose aucune sorte de
  particules. Les actions de particules sont refusées — un effet ne se duplique plus, ni par
  Dupliquer ni en le glissant avec Alt (le glisser le déplace sans le copier) —, et la piste Actif de l'éditeur de séquences n'est plus
  offerte par « Ajouter une piste » (celles qu'une séquence tient déjà restent). « Vérifier la
  scène » ne dit rien d'un acteur dont le module est éteint. Éteindre les particules pose d'abord
  la question : les effets des scènes, les fichiers de particules.
- **Le paysage éteint** : les scènes se jouent comme si elles n'avaient pas de paysage, dans la
  vue, en jeu dans l'éditeur et dans le jeu exporté (un Départ du joueur au-dessus d'un terrain est
  dit se tenir au-dessus de rien), et « Vérifier la scène » comme le panneau Problèmes n'en disent
  rien. Le mode Paysage et son panneau disparaissent (le mode de devant retombe sur Sélection), ainsi que
  les actions du terrain. L'herbe suit : sa section dans le panneau Feuillage et la section
  « Couches du terrain » d'un type sont cachées, les actions d'herbe et Remplir sur un terrain sont
  refusées (Remplir sur une boîte ou un plan marche). Sur une scène qui a un terrain, Réappliquer,
  Resimuler, Sélectionner les invalides et Poser au sol sont refusés aussi : ils jugeraient le
  feuillage posé sur le terrain contre un sol sans terrain, et l'enlèveraient. Le filtre Paysage
  du pinceau et le drapeau « Couches permises » de Réappliquer sont cachés (le drapeau reste
  coché et revient avec le module), et les couches
  permises ou exclues d'un type restent sans effet tant que le paysage est éteint. Le reste du
  mode Feuillage demeure tant que le feuillage est allumé. Pendant une partie lancée dans l'éditeur, le changement est pris à la
  scène suivante où le jeu entre. Tout est gardé dans la scène et revient avec le module. Éteindre le paysage pose d'abord la question :
  les scènes qui ont un relief, une dispersion, de l'herbe.
- **Le feuillage éteint** : aucune plante posée n'est dessinée, dans la vue, en jeu dans l'éditeur
  et dans le jeu exporté, et « Vérifier la scène » ne compte plus les modèles de ses types. Le mode
  Feuillage reste offert tant que le paysage est allumé, pour l'herbe seule (sa liste ne montre
  que l'herbe) ; il disparaît, avec son panneau, quand le feuillage et le paysage sont éteints
  tous deux. La palette, le pinceau, les volumes de pousse et les volumes bloquants n'existent plus
  (les actions du mode sont refusées), un type de feuillage ne s'offre plus dans Nouveau, Fichier ›
  Nouveau fichier ni le « + » du Navigateur de contenu, et la fenêtre Modules compte pour lui les
  scènes qui ont du feuillage posé et les fichiers de type. Tous les types et toutes les instances
  restent dans la scène et reviennent avec le module.
- **L'animation éteinte** : tout reste immobile, dans la vue, en jeu dans l'éditeur et dans le jeu
  exporté. Un modèle ne joue plus de mouvement ni de graphe, une caméra se dessine par son seul
  angle de vue (plus d'objectif de cinéma, de mise au point ni de plan de mise au point), un Lecteur
  de séquence ne joue rien. l'éditeur de séquences et le mode Animation d'un modèle (le mode Squelette
  demeure) disparaissent avec leurs panneaux, ainsi que la ligne Fenêtre › Animations en temps
  réel ; le Lecteur de séquence n'est plus offert dans Placer des acteurs ; les graphes
  d'animation et les séquences ne s'ouvrent plus (leurs onglets se ferment) et ne se créent plus
  par Nouveau, Fichier › Nouveau fichier ni le « + » du Navigateur de contenu. Le choix « Lancer la
  séquence » n'est plus offert au clic d'un bouton d'interface, et la séquence de départ n'est plus
  proposée dans le Mode de jeu. Un script qui demande une séquence (`game.sequence`,
  `game.playSequence`) n'obtient jamais `null` : une séquence immobile, sans erreur, que rien ne
  fait jouer, et qui finit tout de suite — ce que sa fin demande est fait, si bien qu'une
  introduction qui ouvre le premier niveau à sa fin l'ouvre aussitôt. « Vérifier la scène » ne lit plus ni mouvement, ni objectif, ni séquence. Le jeu
  exporté ne charge ni le code de l'objectif de cinéma ni les fichiers de séquence. Éteindre
  l'animation pose d'abord la question : les scènes avec un Lecteur de séquence, les séquences, les
  modèles animés, les graphes, les fichiers de mouvement, les caméras à objectif de cinéma. Les
  mouvements et les séquences enregistrés reviennent avec le module.
- **L'audio éteint** : rien ne s'entend, ni dans la vue, ni en jeu dans l'éditeur, ni dans le jeu
  exporté, et l'éditeur ne fait même pas de contexte audio. Les Sons ambiants, les Volumes audio et
  les sons des séquences restent dans la scène ; un script qui joue un son n'entend rien et n'a
  pas d'erreur. La ligne Fenêtre › Son en temps réel, la page Paramètres du projet › Audio, les
  actions de son et l'éditeur de prise disparaissent (ses onglets se ferment), et la rangée des
  sons de l'éditeur de séquences n'est plus dessinée, ses clips restant dans la séquence. Éteindre l'audio pose
  d'abord la question : les sons ambiants, les volumes audio, les fichiers son.
- **Les effets d'image éteints** : plus de halo lumineux, de profondeur de champ ni de flou de
  mouvement, dans la vue, en jeu et dans le jeu exporté. Dans la vue d'édition seulement, le contour
  de la sélection reste. Les sections Halo lumineux, Flou de mouvement et Profondeur de champ de Détails de la scène,
  et les champs de profondeur de champ d'une caméra (mise au point, ouverture, plan de mise au
  point), disparaissent, et les pistes de profondeur de champ d'une caméra ne s'ajoutent plus au
  Éditeur de séquences. La profondeur de champ d'une caméra suit deux modules : il faut les effets d'image et
  l'animation allumés pour la voir. Éteindre les effets pose d'abord la question : les scènes avec
  un halo, un flou de mouvement ou une profondeur de champ réglés, les caméras qui font le point. Les réglages
  enregistrés reviennent avec le module.

## Mode de jeu et scènes

Un jeu est fait de plusieurs scènes : une ville, la maison où l'on entre, un menu. Ce qu'elles ont
en commun se règle une fois pour le projet, et chaque scène ne garde que ce qui diffère.

Le panneau **Mode de jeu** (**Fenêtre › Mode de jeu**, ou son icône de manette sur le rail de
droite) s'ouvre sous Détails, comme la Qualité du rendu. Il a deux parties.

- **Projet (toutes les scènes)** :
  - **Scène de départ du jeu** : celle sur laquelle le jeu exporté démarre.
  - **Scène ouverte par l'éditeur** : « Dernière ouverte » (par défaut) rouvre la scène sur
    laquelle vous travailliez, retenue dans ce navigateur ; ou une scène choisie.
  - **Le mode de jeu** : le **avatar** joué (voir « L'avatar et le Départ du joueur »), le joueur
    (première personne, troisième personne, vue de dessus), l'interface affichée au départ (un HUD)
    et la carte de touches du joueur (« Par défaut » : les touches intégrées). Chaque scène qui n'en
    décide pas autrement joue ainsi ; ↺ remet la valeur par défaut.
  - **Le personnage**, rangé par sections : **Marche** (vitesses, freinage, rotation du corps),
    **Saut et chute**, **Corps** (hauteur des yeux, masse, poussée), **Vue** (sensibilité, regard
    vers le bas et vers le haut, balancement), **Accroupi**, **Nage et vol** et **Simulation**. Ce
    sont les réglages du personnage du moteur, avec ses valeurs par défaut ; un angle se règle en
    degrés. La taille du corps et le bras de la caméra n'y sont pas : ce sont les pièces de l'avatar,
    sa **Capsule** et son **Bras de caméra** (voir « L'avatar et le Départ du joueur »).
  - **Données de jeu sauvegardées › Effacer** : ce que les scripts gardent dans `game.saved` reste
    d'une partie à l'autre, même après un rafraîchissement. **Jouer** démarre toujours sur la scène
    ouverte ; le jeu exporté, lui, reprend là où le joueur était. Ce bouton vide ce que l'éditeur a
    gardé, pour que le jeu reparte de zéro.
- **La caméra du joueur à pied** se cale comme une caméra posée sur un personnage : c'est
  l'acteur **Caméra** de l'avatar, au bout de son **Bras de caméra**, dans les trois modes. En première
  personne, une caméra posée devant les yeux du modèle (à moins de 50 cm) se tient là où elle est,
  tourne avec le corps, suit la tête du modèle quand l'animation la bouge (marche, saut) et regarde
  où le joueur regarde. Plus loin, elle est au bout du bras, comme en troisième personne : elle
  tourne autour du personnage. Son angle de vue et ses distances sont ceux du jeu. Le modèle
  « Première personne » la pose devant les yeux de Hero (un bras de longueur 0, son bout 30 cm en
  avant).
- **Cette scène** : ce que joue la scène ouverte, avec les mêmes lignes. Chaque ligne montre la
  valeur jouée : celle de la scène, sinon celle du projet. La changer la rend propre à la scène, et
  ↺, actif seulement alors, la rend au projet. Le véhicule et l'avion conduisent une machine de la
  scène : ils se choisissent ici, avec l'**Acteur piloté**, que la liste prend parmi les machines
  du mode, et la **Caméra de poursuite** (distance, hauteur, inclinaison fixe, retard, collision).
  Une scène créée depuis un modèle garde ce que son modèle joue de différent (une scène « Voiture »
  dans un projet à pied reste une voiture).

### L'avatar et le Départ du joueur

Ce que le joueur joue est un **avatar** : un fichier du projet (`Avatars/<Nom>.avatar.json`, dans le
dossier `Avatars` du Navigateur de contenu), défini une fois. Sa racine est ce qui bouge (les pieds d'un
personnage) ; dessous, ce qu'il porte, chaque pièce avec ses propres réglages dans les Détails :
sa **Capsule**, le corps que la physique tient, avec le modèle visible (comme Hero) dessous ; son
**Bras de caméra** et la **Caméra** à son bout ; ses scripts (`player.ts`). Un double-clic sur l'avatar
l'ouvre dans son onglet, avec l'Organiseur, les Détails et le viewport de la scène. **+ › Nouveau
avatar** en crée un, avec une capsule et un bras de 4 m.

- **La Capsule** (icône de pilule bleue, dessinée en cage bleue) : **Hauteur** et **Rayon** du
  corps qui touche le décor. Son origine est son centre : le modèle pend dessous, ses pieds 0,9 m
  plus bas. Le corps du moteur se tient sur les pieds de l'avatar ; quand vous changez la hauteur,
  posez la capsule à la moitié de la nouvelle hauteur pour que sa cage le recouvre.
- **Le Bras de caméra** (flèche rouge, dessiné en trait rouge de son origine à son bout) : ce qui pend
  dessous, la caméra, se tient à son bout, à 0 ; déplacer la caméra dans la vue règle donc sa place
  au bout du bras. En jeu, le bras tourne autour de son origine, là où il est posé, même décalé
  sur le côté ou vers l'avant : montez le bras, le point autour duquel la caméra tourne monte avec
  lui. Ses Détails reprennent tout le formulaire du bras : **Caméra**
  (longueur du bras, décalage du bout, décalage de la cible), **Collision** (tester la collision,
  taille et canal de la sonde), **Réglages caméra** (suivre la rotation du joueur, hériter le
  tangage, le lacet, le roulis) et **Retard** (retard caméra, sa vitesse et sa distance maximale,
  retard de rotation, sous-pas, repères). Les réglages d'un retard restent grisés tant que ce
  retard n'est pas coché, et le pas de temps max tant que les sous-pas sont décochés. Contre un
  poteau, le bras se raccourcit pour que la caméra passe devant ; « Retard caméra » adoucit le
  reste du mouvement.

Le **Départ du joueur** n'est qu'un repère : où l'avatar apparaît, tourné vers où, sous quelle
étiquette. Une scène peut en avoir plusieurs (l'entrée, la porte du sous-sol) : le jeu fait
apparaître l'avatar sur celui que la scène nomme, ou sur le point d'arrivée d'un **Déclencheur ›
Changer de scène**, sans copier le corps sous chacun. Dans la scène, l'avatar se voit, avec son bras
et sa caméra, sur le départ où le jeu commence (**Détails › Départ du jeu**), comme Play l'y fait
apparaître ; les autres départs restent des repères. Un clic sur l'avatar sélectionne son départ ;
l'avatar se modifie dans son onglet.

Un projet d'avant les avatars est converti à son ouverture : ce que portait chaque Départ du joueur
devient un fichier d'avatar (un seul pour les départs portant la même chose), celui de la scène de
départ devient l'avatar du jeu, et chaque départ redevient un repère. Un groupe nommé Capsule qui
porte le modèle devient la Capsule, un groupe nommé ArmCamera qui porte la caméra devient le Bras
ressort (sa longueur et son décalage pris de la place de la caméra, rien ne bouge à l'écran), et
la taille du corps et les réglages du bras que le Mode de jeu tenait passent sur ces pièces.

### Les machines

Un corps dynamique devient une machine dans **Détails › Physique › Machine** : une **voiture**, une
**moto** ou un **véhicule à chenilles** du moteur, ou un **avion**.

- **Un véhicule** part d'une vraie machine selon son type (une Corvette, une Yamaha XJ900, un char
  Abrams) et montre tous ses réglages, rangés comme ses pièces : **Véhicule** (les enfants du corps
  qui sont ses roues, cochés un par un, et leur taille), **Moteur** (couple, régimes, courbe,
  embrayage), **Boîte de vitesses** (rapports, montée et descente, roues motrices),
  **Suspension** et **Direction et freins**. Un type n'affiche que ce qu'il lit : une moto n'a ni
  roues motrices à choisir ni barre antiroulis, un véhicule à chenilles ni braquage ni embrayage.
  Le couple max et le couple par kilogramme se remplacent l'un l'autre, comme le braquage max et
  le rayon de braquage : donner l'un fait disparaître l'autre.
- **Un avion** vole avec le modèle de vol de l'éditeur : poussée, surface alaire, angle de
  décrochage, manœuvrabilité et traînée, ceux d'un avion léger tant qu'on n'y touche pas.

Les véhicules qui ne sont pas pilotés restent posés sur leurs roues pendant le jeu.

Les scènes, l'interface et les commandes se choisissent dans une liste des fichiers du projet,
nommés comme dans le Navigateur de contenu ; un fichier disparu y reste, marqué « introuvable ».

- **Déclencheur › Changer de scène** : la scène où le joueur est emmené quand il entre dans le
  volume (une porte), et le **Point d'arrivée**, un Départ du joueur de cette scène choisi par son
  étiquette. Sans code ; un script fait de même avec `game.loadScene` (voir `scripts.md`).

## Scripts et jeu

Un fichier `.ts` de `Scripts` s'ouvre dans l'éditeur de code, avec la complétion de
l'API de jeu. **Jouer** (Alt+P) lance la scène dans le viewport, et Échap revient à l'édition.
Une partie en pause (un script qui appelle `game.pause()`, l'action `play.pause`, ou le bouton
des erreurs, qui la fige avant d'ouvrir le script fautif) se fige avec ses sons ; **Jouer** la
reprend. L'API est décrite dans `scripts.md`.

## L'éditeur d'interface (mode GUI)

Une interface de jeu (HUD, menu principal, pause) est un fichier `.ui.json` de `GUI/`, au
format d'AI Desktop Studio. **Content Browser › `+` › Nouvelle interface** la crée depuis un
modèle (vide, HUD, menu principal, pause, avec ou sans contrôles) ; un double-clic sur un
`.ui.json` l'ouvre dans un onglet.

- **La barre de gauche** est celle d'ADS : ajouter un élément (panneau, pile, grille, zone
  défilante, écart, texte, image, bouton, jauge, glissière, saisie, case), dupliquer, grouper,
  supprimer, verrouiller, résolution.
- **La page** : un clic sélectionne (⇧ et ⌘ comme dans l'Outliner), un glisser déplace un élément
  placé librement, la molette fait défiler, ⌘ + molette ou le pincement zoome. La barre de zoom en
  bas à droite est celle de l'éditeur d'images, avec ses touches : ⌘= ⌘- ⌘0 (ajuster) ⌘1 (taille
  réelle).
- Tant que l'onglet est devant, **l'Outliner** montre l'arbre de l'interface (glisser pour
  ranger, œil pour cacher) et **Détails** les propriétés de l'élément : placement (ancre, pivot,
  décalage, tailles), style, interaction, propriétés du type, liaisons. Sans sélection, Détails
  règle la résolution et l'affichage au lancement de la scène : une scène qui n'a pas choisi
  ses interfaces montre celles du projet, et cocher ou décocher ici lui donne sa propre liste.
- ⌘Z / ⇧⌘Z annulent dans l'interface, ⌘S l'enregistre, ⌘D duplique, Suppr supprime.

En jeu, l'interface s'affiche par-dessus la vue ; les scripts la pilotent (voir `scripts.md`).

## Modèles 3D

On importe un `.glb`, un `.gltf` (avec son `.bin` et ses images), un `.fbx`, un `.obj` (avec son
`.mtl`) ou un `.usd` dans le Content Browser (glisser-déposer ou menu `+`). **Construire ›
Compiler un modèle…** le compile au format natif du moteur (streaming, LOD, HLOD) dans la page
elle-même : rien à installer, le compilateur (17 Mo) se télécharge à la première compilation, et
les HLOD se cuisent sur la carte graphique. La barre suit la compilation, **Annuler** l'arrête,
et une recompilation garde ce qui n'a pas changé. Le modèle compilé, écrit dans
`Models/<Nom>/`, se place comme un acteur.

Une scène qui nomme un modèle pas encore compilé (un projet importé en zip n'apporte que les
sources) le compile toute seule à son ouverture : la fenêtre **Préparation des modèles** montre
l'avancée de l'ensemble, le modèle en cours et ce qui a échoué, et chaque modèle apparaît dans la
scène dès qu'il est compilé, les plus utilisés d'abord. **Continuer en arrière-plan** ferme la
fenêtre sans rien arrêter (la barre d'état garde l'avancée et un bouton pour arrêter) ;
**Tout arrêter** arrête ce qui n'est pas fini.

Un double-clic sur un modèle glTF (`.glb`, `.gltf`, ou un modèle compilé depuis l'un d'eux) l'ouvre
dans son onglet, comme une scène : chaque nœud du fichier y est un acteur de l'Organiseur, chaque
pièce un maillage qui porte son matériau, chaque os du squelette un os. Un fichier, un onglet ;
mettre le fichier à la corbeille ferme l'onglet. Un modèle compilé depuis un autre format (FBX, OBJ,
USD) ne s'ouvre pas encore : exportez sa source en un seul `.glb`.

Le menu des modes, au début de la barre de la vue, change ce qu'on y travaille, comme Sélection,
Paysage et Feuillage dans une scène :

- **Maillage** : les pièces et leurs matériaux ; l'Organiseur les liste sans les os.
- **Squelette** : les os, dessinés par-dessus le modèle (un os en pointe, de sa tête vers son
  enfant ; l'os choisi en couleur d'accent). Un clic près d'un os le prend, l'Organiseur liste les
  os seuls, et déplacer un os change sa pose de repos.
- **Animation** : à gauche le panneau **Mouvements** (les clips du modèle, la bibliothèque, un
  fichier importé, les clips d'un autre modèle ; un clic en fait jouer un), sur la vue la barre de
  lecture (début, lecture, fin, position, et **Pose de repos** qui remet les os dans la pose que
  le mode Squelette leur donne, souvent en T), dans Détails l'adaptation au squelette, les
  évènements et la correspondance des os. Un os s'y choisit pour le voir ; on ne le déplace pas :
  c'est le mouvement qui le pose.
- **Sculpture** : l'espace est prêt, ses pinceaux viendront.

Les outils de la colonne suivent le mode : un outil que le mode cache repasse sur Sélection (son
raccourci est refusé), et la sélection ne garde que ce que le mode liste, aussi au retour sur
l'onglet. Un os caché, ou sous un parent caché, n'est ni dessiné ni choisi. ⌘S écrit le modèle dans
son fichier et le recompile ; des corrections d'adaptation seules s'enregistrent dans le projet sans
réécrire le modèle.

La page tient jusqu'à 3,5 Go de mémoire de compilation : un million de triangles passe en une
demi-minute environ. Pour plus gros, ou quand la page ne peut pas compiler (navigateur sans
WebGPU pour les HLOD, page servie sans isolation), le pont MCP (**Aide › Connecter une IA**)
compile sur l'ordinateur avec le compilateur natif. Il prend le relais tout seul quand il est
connecté, et la case **Compiler sur cet ordinateur** de la fenêtre Compilation le choisit
d'emblée ; le journal de la compilation dit où elle a tourné et pourquoi.

Chaque modèle a ses propres réglages de compilation, comme les réglages World Grid et les
HLOD Layers : la section **Réglages de ce modèle** de la fenêtre Compilation reprend
toutes les options du projet et marque celles que le modèle remplace (↺ les rend au projet).
**Objets et couches HLOD…**, ou **Réglages de compilation…** au clic droit sur le modèle dans le
Content Browser, ouvre ses couches HLOD (type, couche parente, chargement, grille), ses grilles de
chargement et l’arbre de ses objets (les nœuds de sa source, quel que soit son format : glTF,
FBX, OBJ, USD, `.blend`) : pour chacun, sa couche HLOD, s’il entre dans le HLOD ou y reste tel
quel, s’il se charge par zones, sur quelle grille, et
ses distances d’affichage. Tout s’enregistre dans `Models/<Nom>/.compile.json`, qui suit le
modèle ; le fichier source n’est jamais modifié. **Recompiler** reconstruit le modèle avec ces
réglages, comme le « Build HLODs ».

### HLOD d’une scène

Un grand monde ne tient pas tout entier dans l’ordinateur. Il dessine l’objet lui-même de près (son
détail baisse tout seul avec la distance : vue « Niveau de détail »), puis, plus loin, des maquettes
de plus en plus simples : c’est le **HLOD**. La section **HLOD** des Détails a deux lectures, et la
case **Mode expert** passe de l’une à l’autre pour toutes les sections HLOD.

**Simple** (par défaut) :

- Détails de la scène (rien de sélectionné) : une ligne par étape, « de … m à … m », et son
  **Aperçu** — **Objet en 3D**, **Regroupés** (les mêmes objets, regroupés), **HLOD près**,
  **HLOD moyen**, **HLOD loin**. Chaque étape commence où la précédente s’arrête : changer un début
  change la fin de la ligne du dessus. Les valeurs sont celles du moteur : chaque niveau
  va par défaut 2, 4, 8 puis 16 fois la distance de l’objet en 3D (256 m, 512 m, 1 km, 2 km, 4 km).
  Une valeur qui suit ainsi s’écrit en gris et bouge avec la première étape ; tapée, elle passe en
  blanc et ne bouge plus (sa flèche de remise la rend à la règle).
  **À l’infini** garde la dernière maquette dessinée à toute distance. Sans chaîne à elle, la scène
  prend la chaîne par défaut du moteur (`hlod0` à `hlod3`) ; « À l’infini » étant un réglage de sa
  dernière couche, il écrit alors cette chaîne en fichiers dans le dossier `HLOD`, ou reprend celle
  qu’il y a déjà écrite.
- Détails d’un objet : **Visible jusqu’à** — une distance (une poubelle à 256 m : au-delà, elle
  disparaît, sans maquette) ou **Toujours** / **Avec ses maquettes, jusqu’à 4 km** selon
  « À l’infini » (un bâtiment). Cette distance se lit sur la grille de l’objet : chaque grille a
  les distances de ses propres étapes. Avec ses maquettes, l’objet montre en dessous les étapes
  qu’il traverse — celles de sa couche, sur sa grille — avec les mêmes champs que la scène, et
  combien d’objets les suivent : les changer là les change pour tous ces objets. Un objet mis
  « Toujours chargé » en Expert reste affiché comme tel : il est dessiné lui-même à toute distance,
  sans maquette.

**Expert** : la couche HLOD par défaut de la scène (un fichier `.hlod.json` du dossier `HLOD`, ou la
chaîne par défaut du moteur), les **distances de chargement** — une section repliée par distance,
de la plus proche à la plus lointaine, sa portée et son nombre d’objets à droite, ses réglages du
moteur dedans, **+** pour en ajouter une —, et pour un objet tous ses réglages : distance de
chargement, couche, « Dans le HLOD », « Garder tel quel », distances d’affichage, champ lointain.
Ce qu’un objet ne règle pas lui-même s’affiche tel que le compilateur le lira : les autres règles
qui le désignent (par son nom ou une expression régulière), puis le réglage commun du modèle ou
de la scène. Une règle par maillage, matériau ou `extras`, que la liste des nœuds ne montre pas,
rend les comptes d’un modèle inconnus et l’objet le dit par une note. Le **+** d’un champ de
couche crée la chaîne par défaut du moteur ou une recette seule (Allégé, Fusionné, Simplifié,
Silhouette), ouverte dans son onglet. Les explications sont dans les
infobulles.

Les HLOD de la scène se construisent tout seuls : enregistrer la scène, quand ses modèles ont changé
depuis la dernière construction, la relance en arrière-plan (un tiers des cœurs). Cela s'active
avec la prochaine version du moteur, qui garde la construction dans la mémoire de la page ; d'ici
là, `level.buildHlod` la lance à la demande. Les modèles de la scène forment un seul monde : un seul
découpage en cellules et une seule chaîne de maquettes pour tous les bâtiments, selon les étapes
ci-dessus (les maquettes de bâtiments voisins se fondent dans une même cellule). Une ligne de la
barre d'état suit le travail et l'arrête ; le résultat s’écrit à côté de la scène, dans `<nom>_HLOD`, et la vue
d’édition le dessine aussitôt à la place des modèles. La page compile une chose à la fois : un
modèle à compiler passe devant un HLOD qui attend son tour, mais attend la fin de celui qui calcule.
Un objet posé à la main, animé, scripté ou caché n’y entre pas encore. Dès qu’un modèle change
(déplacé, réglé, changé de modèle), les objets se redessinent eux-mêmes et une note dit de
reconstruire ; annuler le changement rend le monde construit.

L’œil **Aperçu** d’une étape la montre quelle que soit la distance (`viewport.showHlodLevel`) :
la maquette cuite à ce niveau se voit sans reculer (**Objet en 3D** et **Regroupés** montrent les
objets eux-mêmes). Seul l’œil cliqué s’allume ; un second clic rend chaque étape à sa distance,
ouvrir une scène, lancer le jeu ou passer en Expert aussi, et rien n’est enregistré.

- Dans les Détails de la scène, l’étape s’affiche partout dans la vue. Une fois les HLOD
  construits, ce sont ceux de toute la scène ; avant, le moteur ne dessine que les maquettes du
  premier modèle chargé avec HLOD, et l’œil d’un niveau qu’aucun modèle ne construit est grisé.
- Dans les Détails d’un objet (un seul sélectionné), l’œil montre ce seul bâtiment à l’étape
  choisie, sa cellule seule : les autres cellules ne s’affichent pas pendant ce temps, les
  lumières et les objets hors cellule restent. Les bâtiments d’une même cellule partagent leur
  maquette et s’affichent ensemble. L’œil est grisé, et sa bulle dit pourquoi, tant que les HLOD
  de la scène ne sont pas construits ou plus à jour, ou pour un objet qui n’y est pas.

En édition, tant que les HLOD de la scène ne sont pas construits, la vue dessine la scène entière,
d’où qu’on la regarde — en vol comme en dézoomant —, même au-delà des distances de chargement des
modèles. Une fois construits, elle charge autour de la caméra et les maquettes prennent le relais
au loin, comme en jeu. La **Vue jeu** (⇧G) rend les distances du jeu,
pour voir ce que le joueur verra et où les maquettes prennent le relais.

En jeu, la caméra est une source de chargement : les cellules de la scène construite se chargent autour d'elle. Le composant **Source de
chargement** (Détails, section Composants) en fait une de plus de n'importe quel acteur — un joueur
vu de loin, un véhicule, un lieu que la partie va atteindre —, avec sa priorité, l'état qu'elle
demande (affichées ou seulement chargées), les grilles qu'elle vise et ses formes. Le réglage **La
caméra sert de source** (chargement du monde, dans les réglages) décoché, rien ne se charge plus
qu'autour de ces acteurs. L'acteur qui porte une source reste toujours chargé, hors du chargement
par zones et du HLOD : sa propre cellule ne peut pas l'emporter.

Un modèle animé, un objet scripté ou poussé par la physique reste à part pour l’instant : ses
réglages sont grisés, et leur bulle dit pourquoi.

## Générer avec une IA

Le panneau **Génération** (à gauche, après le panneau propre à chaque vue) crée un modèle 3D,
une image, une texture ou un ciel avec une IA cloud, comme celui d'AI Desktop Studio. Il est là
dans toutes les vues, et sa famille suit l'onglet ouvert : 3D pour le niveau et les personnages,
Texture pour une matière, Image pour une image, une interface ou des particules, Audio pour un son. Seul **Scenario** est
branché pour l'instant ; son catalogue (plus de 600 modèles, dont Tripo, Hunyuan, Meshy, Rodin et
Trellis pour la 3D) se lit en direct.

1. **Réglages › Clés API** : ajoutez votre clé et votre secret Scenario (une clé refusée y est
   marquée « Non connecté »). Ils restent dans ce
   navigateur et ne partent qu'à Scenario ; ils ne sont jamais écrits dans le projet ni dans un
   export.
2. Dans le panneau, choisissez la **Famille** (Image, Vidéo, 3D, Audio, Texture, Ciel), puis le
   **Modèle**. La famille **Texture** propose les modèles de texture de Scenario (Scenario Texture,
   Ideogram V4 Tiling…), qui créent une image sans raccord : à ne pas confondre avec une matière de
   l'éditeur, le document `.mtlx` qui peut s'en servir. Ses anciens modèles de style, qui ne publient aucun
   réglage et qu'aucun formulaire ne peut lancer, ne sont pas proposés.
   L'**Opération** se déduit de ce qui est sélectionné : une image choisie dans le Content Browser
   propose « Image vers 3D » et remplit le champ image du modèle ; rien de sélectionné propose
   « Texte vers 3D ». Le formulaire est celui que le modèle publie.
3. **Générer** affiche d'abord le coût estimé (en unités de crédit) sur le bouton. La génération
   se suit dans le panneau et dans la barre d'état, et continue si l'on ferme l'onglet : elle est
   reprise et récupérée au prochain démarrage.
4. Le résultat est seulement rangé, car une génération prend plusieurs minutes et l'on continue à
   travailler : un modèle dans `Models/` (puis compilé), une texture dans `Materials/`, un ciel dans
   `Skyboxes/`, une vidéo dans `Video/`, un son dans `Audio/`, une autre image dans `Images/`. Rien
   n'entre dans la scène ni dans une matière, et le Content Browser ne bouge pas : c'est vous qui
   glissez le fichier où il sert, ou passez par le clic droit **Envoyer vers** : une texture, par
   exemple, **Utiliser comme couleur de base** devient l'image de couleur de la matière des
   maillages sélectionnés dans la scène (grisé, en disant pourquoi, sans maillage choisi ou quand il
   porte une matière de fichier). La ligne de la génération terminée dit où le fichier est rangé
   (« Rangé : … »), et son bouton **Afficher dans le Navigateur de contenu** l'y montre, à votre
   demande seulement ; un fichier déplacé ou supprimé depuis est dit sur la ligne. La barre d'état
   garde « N générations terminées » pour y revenir. Un ciel généré s'ouvre d'un double-clic (voir
   « Les ciels ») et se met derrière une scène par la ligne **Ciel** de Détails, sans sélection.
   Une exception : une génération partie avec les pixels d'une image ouverte (une retouche par IA,
   ou la ligne **Image ouverte** des Sources) revient aussi dans cette image, en nouveau calque
   (voir « L'éditeur d'images »).

Un agent fait la même chose par les actions `models.search`, `models.readGenerationModelFields`,
`generator.prepare`, `cost.estimate`, `generator.submit` et `job.waitForCloudGeneration`.

### Ma bibliothèque : ce que votre compte a déjà généré

Tout ce que le compte Scenario a généré ou envoyé, ici ou ailleurs, se retrouve dans le **Navigateur
de contenu**, à la ligne **Ma bibliothèque**, la première de la liste des dossiers. Un clic montre
ses assets à la place des fichiers du dossier ; un clic sur un dossier revient au projet. Rien n'est téléchargé
pour regarder, et rien n'est dépensé.

- La barre du haut cherche dans la bibliothèque (le prompt et la description, côté Scenario),
  filtre par **Type** (Image, Vidéo, Audio, Maille, Skybox) et passe des vignettes à la liste.
  En liste, le chevron d'une ligne déplie ce que la bibliothèque en dit : dimensions, taille, date,
  modèle, graine et prompt.
- Chaque vignette porte sa nature en haut à gauche et, en haut à droite, où elle est : « Dans votre
  bibliothèque — pas sur ce disque », ou « Synchronisé avec la bibliothèque » quand le projet l'a
  déjà.
- **Double-clic** sur un asset : il arrive dans le projet s'il n'y est pas déjà, puis s'ouvre, comme
  un fichier du projet. Une image s'ouvre dans son onglet ; un modèle aussi, seul sur un sol, qu'on
  fait tourner au pointeur, compilé d'abord si besoin et sans entrer dans la scène. Pendant le
  téléchargement, la vignette le montre ; une erreur passe par une notification.
- Plusieurs assets choisis (⌘ ou Maj) puis le bouton **Télécharger** de la barre (grisé tant que rien
  n'est choisi) ou le clic droit **Télécharger N assets** : les fichiers arrivent dans le projet,
  rangés comme une génération (un modèle dans
  `Models/` puis compilé, une texture dans `Materials/`, un ciel dans `Skyboxes/`, une vidéo dans
  `Video/`, un son dans `Audio/`, une autre image dans `Images/`). Le téléchargement se suit au-dessus
  du navigateur ; une fois fini, cette bande disparaît, et une notification dit où sont les fichiers
  et les montre sur demande. Rien n'entre dans la scène et le navigateur ne bouge pas.
- **Glisser** une vignette sur la vue ou sur un champ qui prend sa sorte (une texture sur un canal de
  matière, une image ou une vidéo sur la source d'un ciel) : l'asset est téléchargé au dépôt, rangé
  comme ci-dessus, puis utilisé là comme un fichier du projet glissé au même endroit. Un modèle est
  placé dans la vue une fois compilé, là où vous l'avez lâché. Un échec est dit dans la bande et le
  journal, et rien n'est laissé à moitié fait. Un dossier ou une collection ne prend pas une
  vignette de la bibliothèque.
- Un asset déjà dans le projet n'est jamais téléchargé ni réécrit une seconde fois (vous avez pu le
  modifier) : la ligne dit « Déjà dans le projet » et offre de le montrer, et un glisser utilise ce
  fichier. L'éditeur s'en souvient dans `.index/remote-assets.json`, qui
  suit les fichiers déplacés ou renommés ; un fichier mis à la corbeille peut être téléchargé de
  nouveau.
- Sans clé, le panneau propose de la configurer, comme le panneau Génération. Une clé refusée, un
  réseau coupé ou trop de requêtes sont dits en une phrase, avec **Réessayer**.

Un agent fait la même chose par `cloud.browseAccountLibrary` (lire une page, chercher, filtrer) et
`cloud.pull` (télécharger), et montre la bibliothèque à l'écran par `content.view { source: "mine" }`.

## Personnages et animations

Un modèle placé joue ses animations : sa section **Animation**
(Détails) choisit le mode (**Une animation** ou **Un graphe d’animation**), le **Clip** — un des
siens, un mouvement du projet (`Animations/*.glb`) ou un clip de la bibliothèque d’AI Desktop
Studio, adapté à son squelette —, **En boucle**, la **Vitesse**, **Lecture auto**, **Départ (s)**,
et les **évènements** que les scripts entendent (`game.on`). Pendant l’édition, chacun garde sa
pose ; **Fenêtre › Animations en temps réel** les joue en direct dans la vue. Ils jouent toujours
en jeu et dans le jeu exporté, et un
script les pilote par `self.anim` (voir `scripts.md`).

Un modèle et le fichier dont il est compilé ne font qu’une ligne dans le Navigateur de contenu : le fichier reste en coulisses pour recompiler, et part à la corbeille avec le modèle (s’il n’en sert pas un autre). Double-cliquer sur la ligne ouvre le modèle dans son onglet ; **Placer**, dans son menu, ou un glisser-déposer le pose dans la scène.

Le bouton **Ouvrir ses mouvements**, à droite du Clip, ouvre l’onglet du modèle dans son mode
**Animation** (voir **Modèles 3D**) : choisir un mouvement, le voir adapté à son squelette —
déplacement de la racine, échelle, correspondance des os, poses de référence, chaînes et profils —,
puis **Enregistrer le mouvement** dans `Animations/`. Un modèle sans squelette ne joue que ses
propres clips, et n’a rien à adapter.
Un état d’un graphe d’animation peut mélanger plusieurs clips le
long d’un paramètre (**Mélange 1D**, le Blend Grid 1D) et porter des marqueurs.

Les matériaux d’un modèle se modifient dans son onglet, sur les Détails de la pièce qui le porte,
comme ceux de n’importe quel maillage ; un matériau partagé par plusieurs pièces change sur toutes.
⌘S l’écrit dans le fichier du modèle (`.glb`) puis recompile le modèle : les scènes et le jeu le
voient alors aussi. Le fichier tel qu’il était avant le premier enregistrement reste caché dans le
dossier du modèle, et **Revenir à l’original** le remet en place.

Les images d'un modèle glTF se peignent dans l'éditeur d'images. Une carte d'un matériau, dans les
Détails d'une pièce de son onglet, ouvre son image dans un onglet à elle, nommé d'après le modèle
et le rang de l'image (`Crate.glb › 0`) : calques, pinceaux,
filtres, ⌘Z / ⇧⌘Z, tout y marche comme sur une image du projet. Elle s'ouvre telle que ses
pixels sont rangés, comme le modèle la pose sur ses UV : un JPEG que son EXIF fait tourner (la
photo d'un téléphone) n'est pas tourné, et ⌘S le réécrit sans cette marque, si bien que la texture
ne tourne pas sur le modèle. ⌘S l'écrit dans le fichier du
modèle, qu'elle soit rangée dans le `.glb`, dans une adresse `data:` du `.gltf`, ou dans une image
que le `.gltf` nomme à côté, et dans son format : un PNG reste un PNG, un JPEG ou un WebP est
réencodé tel quel (en qualité 90 %), et les calques sont aplatis — le modèle ne garde que l'image.
Le modèle — et tout autre modèle compilé depuis ce fichier, où qu'il ait été compilé — est alors
recompilé, et la scène montre la nouvelle image dès la fin de la compilation (moins d'une seconde
pour un petit modèle) ; un export attend la fin de toute compilation en cours, si bien que le jeu
exporté porte la nouvelle image. Avant même ⌘S, la scène montre l'image telle qu'on la peint, sur
chaque copie du modèle — la maquette lointaine de son HLOD garde l'image cuite —, un instant après
chaque trait, et la garde tant que son onglet reste ouvert, enregistrée ou non. Fermer l'onglet
rend au modèle son image cuite : celle d'avant tant que la compilation n'est pas finie. Comme pour
les matériaux, chaque modèle compilé depuis ce fichier garde caché le `.glb` ou le `.gltf` d'avant
la première modification, et **Revenir à l'original**, depuis n'importe lequel, le remet et les
recompile tous ; une image rangée à côté du `.gltf` est, elle, écrite par-dessus comme toute image
du projet. Un navigateur qui ne sait pas encoder le format de l'image (Safari pour le WebP) refuse
l'enregistrement plutôt que d'écrire un autre format. Ne se peint pas, et l'éditeur dit pourquoi,
une image compressée pour la carte graphique (KTX2, Basis, DDS), d'un format inconnu, ou rangée dans
un fichier `.bin` que le `.gltf` partage avec ses maillages (enregistrez alors le modèle en un seul
`.glb`). Un onglet d'image de modèle ne se renomme pas et ne se supprime pas : c'est le modèle qui
porte le nom et le fichier. Un agent fait de même avec `model.listImages`, puis `image.open` et
`image.save` sur le chemin qu'elle donne.

## Exporter

**Construire › Exporter le jeu** produit une archive HTML/JS jouable hors de l'éditeur, avec le
moteur, les scènes et les scripts compilés. Le README joint explique comment la servir. L'archive
est plus légère quand le projet éteint des modules : les fichiers du moteur que seuls ces modules
demandent n'y sont pas (sans physique, ni son worker ni son WebAssembly), le jeu n'allant jamais
les chercher. La
compilation encore en cours d'un modèle qu'une scène place est attendue d'abord, et le journal dit
lesquelles ; si la dernière compilation d'un tel modèle a échoué ou a été arrêtée, l'export est
annulé en nommant le modèle : recompilez-le, puis exportez. Le HLOD d'une scène en construction
n'est attendu que pendant qu'il écrit ses fichiers : tant qu'il calcule (parfois une demi-heure), le
jeu prend le dernier HLOD fini de la scène, et le journal le dit ; ce HLOD n'écrit rien tant que le
jeu se construit. Un modèle qui attend son tour derrière un HLOD en calcul annule l'export :
attendez la fin du HLOD, ou arrêtez-le dans la fenêtre Compilation des modèles.
**Fichier › Exporter la scène** écrit la scène ouverte en glTF, un format que les autres logiciels
3D lisent. Le `.glb` est un seul fichier. Le `.gltf` est un texte lisible, livré dans un zip avec ses
données (`.bin`). Le fichier garde les acteurs, leurs parents, les formes, les matières, les images,
les lumières et les caméras. Le format ne garde pas tout : une fenêtre dit d'abord ce qui sera perdu,
et le Journal de sortie le garde. Un modèle compilé devient un repère vide : partagez son fichier
source. Le paysage, les objets dispersés, le feuillage, le ciel, la physique et les sons ne sont pas
écrits. Une caméra perd sa mise au point et ses effets.

**Fichier › Exporter le projet** produit une archive `.zip` du projet, réimportable.
**Fichier › Importer un projet (.zip)**, ou un zip de projet déposé dans le Content Browser, demande
où il va quand un projet est ouvert : **Nouveau projet** en fait un projet à part, ouvert à la
place de celui-ci (le travail non enregistré est réglé d'abord) ; **Ajouter au projet ouvert**
range ses scènes, modèles, images… dans les dossiers du même rôle de ce projet, qui reste ouvert
avec ses réglages. Rien n'est écrasé : un nom déjà pris reçoit un numéro (`lamp 2.glb`, et son
modèle `lamp 2`), et les scènes du zip suivent. Le Journal de sortie dit combien de fichiers sont
arrivés et ce qui a été renommé. Dans les deux cas, les modèles que les scènes nomment et qui ne
sont pas encore compilés le sont ensuite, sous la fenêtre de préparation des modèles.
