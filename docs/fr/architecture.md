# Architecture

## Le principe

Le document est la vérité : une scène est un fichier JSON (`.scene.json`) validé par zod
(`src/model/level.ts`). La scène du moteur n'en est qu'une projection, refaite à chaque
changement (`src/runtime/levelSync.ts`). Toute modification passe par une **action** :

```
bouton, raccourci, menu, IA (MCP / WebMCP)
        │
        ▼
runAction(nom, entrée)  ── zod vérifie l'entrée ── journal (Journal de sortie, activité IA)
        │
        ▼
édition pure du document (src/model/edits.ts) ── historique (annuler / rétablir)
        │
        ▼
store zustand (src/stores/level.ts)
        │
        ├──► panneaux React (Outliner, Détails…)
        └──► viewport (src/engine/viewport.ts) ──► scène Trillion3D
```

Un glisser du gizmo donne une seule étape d'annulation : chaque pas porte le même identifiant
de geste, que l'historique fusionne.

## Les panneaux

Le cadre est `@pasquelin/panels` ; la liste des panneaux est `features/shell/panels.ts`
(`PANEL_SPECS`), le mécanisme d'ADS (`helpers/toolRegistry.ts`, `shared/domain/tool.ts`) :

- **Un panneau qu'on n'offre pas est un panneau qu'on ne déclare pas** : son icône quitte le rail,
  sa moitié retombe sur le panneau déclaré avant lui, et le reprend quand il revient.
- `modes` : les modes qui l'apportent (Paysage, Feuillage). `requires` : ce que l'onglet devant
  doit être, comme `ToolPlacement.requires` d'ADS — `levelDocument` (la scène ou une séquence ; pas
  d'onglet compte comme la scène), `outlinedDocument` (la scène ou une interface),
  `materialGraph` (une matière ou une fonction), `materialInstance`. `meets` y répond depuis
  `panelStateOf()` : le genre de l'onglet devant (`useFrontDocument`) et, pour une matière, son
  type une fois lu (une matière en cours de lecture compte comme une matière à graphe).
- Un panneau peut être **placé deux fois** pour des onglets qui le veulent ailleurs : Détails est à
  droite sous l'Outliner, à gauche sous l'Aperçu d'une matière, en haut à gauche d'une instance.
  `panelsOffered` garde le premier placement que l'onglet satisfait ; `PANELS_ONCE` liste chaque
  panneau une fois (le menu Fenêtre). `panelRefusal` dit ce qu'attend un panneau absent : le menu
  Fenêtre le grise avec cette raison, `editor.showPanel` le refuse.
- Les **vues** du cadre (chacune garde ses panneaux ouverts, les largeurs sont partagées) : la vue
  `default` pour la scène et tout autre onglet, la vue `material` pour l'éditeur de matières,
  ouverte la première fois sur ses moitiés (`MATERIAL_OPEN`) avant que le cadre ne la règle contre
  les panneaux de la scène. `followDocuments` y suit l'onglet devant ; la vue agrandie (`maximize.ts`)
  passe par-dessus et rend, en sortant, celle de l'onglet devant (`enterDocumentView`).
- `followModes` lie un mode et ses panneaux, et ne quitte pas le mode quand c'est l'onglet devant
  qui les retire : le mode attend le retour de la scène.

## Les actions

`defineAction({ name, title, description, input, risk, run })` dans
`src/core/actions/registry.ts`. Le catalogue (`catalog.ts`) les enregistre par domaine :
éditeur, projet, scène (`level.*`), viewport, moteur, fichiers, code, jeu, export, compilation. La
description et le schéma zod (converti par `z.toJSONSchema`) deviennent l'outil MCP, sous le même
nom avec `_` à la place de `.`.

Le `risk` dit ce qu'une action peut faire :

- `read` : lit sans rien changer ;
- `edit` : modifie la scène ou le projet, et s'annule ;
- `files` : écrit des fichiers ;
- `destructive` : supprime.

## Les Détails et l'historique d'annulation

- **Plusieurs acteurs** : les Détails écrivent sur l'ancre (le dernier acteur choisi) et sur les
  acteurs choisis de son genre (`features/details/detailsTargets.ts`), en un pas
  (`level.updateActor { ids }`, `engine.setActorFields { ids }`). La fusion par acteur se fait
  dans l'action, si bien qu'un agent obtient la même chose que le panneau. Les lignes moteur
  écrivent par les deux modes de l'action (`useEngineWrite`) : `set` (`values`) pose une valeur
  entière sur chacun (un Coller, un préréglage), `edit` (`patch`) ne pose que les clés touchées
  d'un champ structuré (une réponse de collision, une moitié de l'amortissement, un canal de
  lumière), fusionnées dans la valeur propre de chaque acteur (`model/engineFields.ts`, à partir
  du défaut du moteur quand l'acteur n'en a pas) : chacun les prend, même celui qui les avait
  déjà, et ce qui différait ailleurs entre eux reste à eux. Un champ où ils diffèrent dit
  « Valeurs multiples » (le `mixed` des champs) ; un champ que l'un d'eux n'a pas n'est pas
  dessiné. Des genres différents ne gardent que Transformation et Acteur.
- **Recherche** (`details.search`) : `components/propertyFilter.tsx`. Une ligne (`PropertyLine`)
  dont le nom ne contient pas les mots n'est pas dessinée, sauf sous une section dont le titre les
  contient (`PropertySection`) ; une section sans ligne dessinée est masquée par `:has` ; toute
  section s'ouvre pendant la recherche, et le corps est remonté sous une autre clé, si bien que les
  plis reviennent à leur défaut une fois la recherche effacée.
- **Historique d'annulation** : celui du document au premier plan — la scène, une matière, une
  interface, un système de particules, une séquence, une carte de commandes, un graphe
  d'animation, un son (`features/history/historySources.ts`, qui lit chacun par la même forme). Chaque
  pas est nommé d'après l'action qui l'a poussé (`actionInProgress` du registre : celle dont le
  `run` est en cours, sinon la dernière action d'édition qui attend sa réponse, pour un document
  écrit après la lecture de son fichier), un pas sans action (un glisser des poignées, un calque
  tracé sur la toile) d'après l'opération que dit son id (`stepFacts`), que `history.list` rend
  aussi. `history.list`, `history.undoTo` (un seul passage dans le store, quel que soit le nombre de
  pas franchis), `history.clear` (l'état modifié reste juste), chacune avec un `path` facultatif.

## Le moteur

- **Version figée** : le commit de `package.json` (`trillion3d.commit`). `pnpm engine` récupère
  les sources et génère les types.
- **Bundle d'exécution** : `public/engine/engine.js`, chargé à la demande.
- **Compilateur de la page** : `scripts/engine-compiler.ts` publie à côté de lui
  `trillion3d-compiler.wasm` et ses deux workers, après avoir vérifié que le module vient bien du
  commit épinglé (son `implementationHash` refait depuis les sources qu'il dit avoir hachées).
  `src/features/compile/compileRoute.ts` choisit la page ou le pont, `pageCompile.ts` appelle
  `prepareInBrowser` et `listNodesInBrowser`, `jobs.ts` lit la source, écrit le dossier compilé
  et suit le travail. `sourceObjects.ts` montre les nœuds de toute source (glTF, FBX, OBJ, USD,
  `.blend`) tels que le compilateur les publie, et passe la conversion à la compilation suivante.
- **Schéma** : `public/engine/schema.json` est généré depuis les tables du moteur
  (`scripts/engine-schema.ts`). Il couvre 52 familles et plus de 1 800 réglages, la qualité,
  83 vues de diagnostic, les champs des matériaux, des lumières, des objets et des corps
  physiques, les cinq parties du ciel et les options du compilateur. Les formulaires
  (`SchemaForm`, `SettingSchemaList`) et l'action `engine.schema` lisent ce fichier. Les phrases
  anglaises des champs sont à part (`schema-descriptions.json`, 3/4 du poids) : le démarrage s'en
  passe, le premier formulaire qui dessine un champ et `engine.schema` les chargent
  (`loadEngineDescriptions`).
- **Application des réglages** : `src/engine/engineSettings.ts` fusionne le projet et la scène,
  puis écrit chaque famille par `world.<membre> = { champ: valeur }`.

## Le jeu

`src/runtime/` ne dépend pas de React : le même code tourne en mode Jeu et dans le jeu exporté
(`player.ts`). Les scripts sont compilés par sucrase, en gardant les lignes d'origine, puis
reçoivent l'API `@game` (`game.d.ts` en est la référence unique). La physique est celle du
moteur.

Les deux reçoivent le manifeste du projet entier (`GameOptions.project`), jamais une partie :
`createGame` en tire ce qu'il applique par `gameSettings` (Paramètres du projet › Moteur sous ceux
de la scène, la qualité, la physique, › Audio). `player.test.ts` compare ce que le mode Jeu et le
jeu exporté donnent à `createGame` pour un même projet. La pause (`game.pause()`, `play.pause`,
l'onglet caché du jeu exporté) est celle de `createGame` : elle fige la partie et sa physique, et
suspend le contexte audio de la page (`holdPageAudio`).

L'export copie `public/player`, le bundle de `player.ts` (`pnpm player:build`). Il ne peut pas
être périmé : `build-player.ts` écrit à côté `inputs.json`, l'empreinte de chaque fichier lu par
esbuild ; le plugin Vite `scripts/fresh-player.ts` la compare aux sources à chaque requête
`player/…` (l'export lit `player/files.json` en premier) et avant `vite build`, et reconstruit le
bundle s'il le faut (une demi-seconde). Un échec de cette reconstruction refuse l'export avec
l'erreur d'esbuild. Rien n'est reconstruit à chaque enregistrement : une source laissée à moitié
écrite par quelqu'un d'autre ne gêne qu'au moment d'exporter.

Un sol sans corps physique (Physique › Simulation : Aucune, comme le sol du modèle « Basique »)
est traversé, en mode Jeu comme dans le jeu exporté, puis la hauteur de chute ramène le
personnage au départ. `model/playerGround.ts` le repère avant de jouer (une ligne du panneau
Problèmes) et le journal du jeu le redit au démarrage, puis à chaque chute.

## La bibliothèque de modèles

Un modèle de départ est de la donnée, jamais du code spécial : `particleSystem.create { template }`
et ses pareils restent l'unique façon de créer un document, pour un bouton comme pour un agent.

- **Les modèles** restent chez leur type : `model/particleLibrary/` (recettes et familles d'effets),
  `features/material/materialLibrary/`, `features/sequencer/sequenceLibrary/`,
  `features/gui/guiLibrary.ts`, `features/input/inputLibrary.ts`,
  `features/animation/animationLibrary.ts`, `features/foliage/foliageTemplates.ts`,
  `templates/templates.ts`, `templates/scripts.ts`. Chacun exporte ses familles
  (`model/templateFamily.ts`), `essentials` en tête : ce que montre la ligne de « Nouveau document ».
- **Le catalogue** (`features/library/libraryCatalog.ts`) les réunit : une table par type, ses
  familles et l'endroit de ses textes, la recherche et le découpage en groupes. `libraryIcons.ts` tient
  le glyphe de chaque modèle. `library.list` donne le tout aux agents.
- **L'interface.** `LibraryRail`, `LibraryGrid` et `LibraryPreview` sont les trois colonnes,
  assemblées par `LibraryWindow` (« Voir plus », un seul type, répond par le modèle choisi) et
  `LibraryPanel` (tous les types, crée et glisse). Une tuile est `NewDocumentTemplateTile`, celle de
  la ligne de la fenêtre.
- **Créer.** `libraryMaking.ts` appelle l'action du type (`creationOf`) sous un nom libre, tiré de la
  légende du modèle. Une tuile lâchée sur le viewport (`viewport/dropLibraryTile.ts`) crée le fichier
  puis suit le chemin d'un fichier lâché depuis le Navigateur de contenu.
- **Les particules n'ont pas de module de plus.** Toute la richesse vient de l'empilement d'émetteurs
  étagés par leurs rafales (`particleLibrary/recipes.ts`) : ce que le moteur ne sait pas faire est
  dans `ecarts-moteur.md`, jamais simulé par du code propre à un modèle.
  `particleLibrary.test.ts` vérifie chaque système : schéma, budget de pools, paramètres liés.

## Les particules

Un système de particules est un fichier `.particles.json` (`src/model/particleSystem.ts`),
réduit à ce que le moteur joue : des émetteurs faits d'une pile de modules,
et des paramètres utilisateur. `src/runtime/particles/` le joue sans React, dans le viewport, en
jeu et dans le jeu exporté : `plan.ts` le traduit en pools du moteur (`world.particles.add`),
`effectInstance.ts` tient les boucles, les rafales, les courbes, les paramètres et refait un pool
quand ce qu'un pool fixe change, `effects.ts` suit les acteurs « Effet de particules » d'un monde,
`gameEffects.ts` donne `game.effect` et `game.spawnEffect`. L'éditeur (`src/features/particles/`)
a son onglet, avec un aperçu dans un monde à lui, et ses actions `particleSystem.*`.

## Les tables de données

Une table de données est un fichier `.table.json` (`src/model/dataTable.ts`) : des colonnes typées
et des lignes nommées, la colonne `Name` n'étant pas une colonne du fichier mais le nom de chaque
ligne. `dataTableEdits.ts` tient les modifications et leurs refus, `dataTableCsv.ts` le CSV dans les
deux sens. L'éditeur (`src/features/dataTable/`) montre les lignes au centre et les modifie dans
Détails ; ses actions sont `dataTable.*`. `src/runtime/gameData.ts` lit, avant les scripts, les
tables et les fichiers JSON du rôle `data` par la même voie que les interfaces (`DocumentSource`),
et donne `game.data`. Le jeu exporté les liste dans `game/tables.json` et `game/data.json`.

## Les personnages et l'animation

Un acteur modèle joue ce que disent ses Détails › Animation (`ModelActor.animation`, la catégorie
Animation d'un Skeletal Mesh) : une animation seule, ou son graphe (`animator`). Le même
code tourne dans le viewport (`features/animation/viewportAnimation.ts`, « Temps réel »), en jeu
et dans le jeu exporté :

- `runtime/animation/modelAnimator.ts` : un modèle, son mixeur, le mode, ce que demande `self.anim`
  (jouer, fondu enchaîné, état forcé, pause), les évènements mis sur le bus ;
- `runtime/animationMachine.ts` : la machine d'ADS (marqueurs, état forcé) et le Blend Space 1D ;
  `runtime/animation/clipPlayer.ts` : une animation seule, ses fondus et ses notifies ;
- `runtime/animation/modelClips.ts` : la clé d'un clip (`clipKeyOf`) en `Clip` du moteur — un clip
  du modèle, un mouvement du projet (`Animations/*.glb`), un clip de la bibliothèque d'ADS
  (`public/animations`, copiée par `scripts/copy-animations.ts`) — reciblé au premier usage
  (`retarget.ts`, rôles d'`engines/scene/boneRoles.ts`) ; `motionGlb.ts` lit et écrit le glTF.

L'onglet Personnage (`features/character/`, l'atelier d'ADS) montre un modèle
dans un monde à lui, joue un mouvement reciblé, en dit l'ajustement et l'enregistre ; ses Détails
et ses actions `character.*` passent par `characterDocs.ts`. Sous la vue, la frise des évènements
(`components/CharacterNotifies.tsx`, la piste Notifies) pose, déplace et renomme les
notifies d'un mouvement du projet : `motionNotifies.ts` les écrit dans son fichier (glTF,
`animations[i].extras.aidesktopstudio.notifies`, en secondes), chaque geste étant un pas de
l'historique de l'onglet (`pushCharacterStep`). Un modèle qui joue le clip les entend en comparant,
d'une image à l'autre, le temps de chaque clip montré (`passedNotify`). L'export joint les clips de
la bibliothèque qu'un graphe, un script ou une séquence nomme (`exportClips.ts`).

Une séquence anime un modèle par sa piste Skeletal Animation (`SequenceBinding.animation` : des
sous-pistes de blocs, les `ClipLane` d'ADS ; chaque bloc un clip, son décalage, sa vitesse, sa
boucle, ses transitions d'entrée et de sortie). `runtime/sequenceAnimation.ts` porte `clipBlendAt`
d'ADS : à la tête, les poses et leur poids, plus le poids de la piste entière sur l'animation propre
du modèle (rien avant le premier bloc ni après le dernier, comme le Restore State). Le
lecteur (`sequencePlayer.ts`, `animateFrame`) les remet à `modelAnimator.sequence` — dans l'aperçu
(`features/animation/viewportAnimation.ts`, `sequenceViewportModel`), en mode Jeu et dans le jeu
exporté. Dans le `.otio`, chaque sous-piste est une piste de clips (rôle `skeletalAnimation`), chaque
bloc un clip qui renvoie à son fichier de mouvement, sa vitesse un `LinearTimeWarp`.

## L'éditeur d'images

Le moteur de toile d'AI Desktop Studio est porté sans son IA dans `src/engines/canvas/` : Pixi.js 8
sur WebGL (`engines/core/mount.ts`, avec `pixi.js/unsafe-eval` et les modes de fusion avancés), une
chaîne de classes de `CanvasStateBinding` à `CanvasEngine`. Le document est une pile de calques en
données pures (`canvasState.ts`, `canvasLayers.ts`) ; les pixels vivent dans une texture par
calque, et l'annulation d'un trait rejoue des tuiles GPU d'avant et d'après (`tiles.ts`,
`PixelPatches.ts`), l'historique ne tenant qu'un identifiant de patch (`commands.ts`,
`paintPixels`). `CanvasPixels.flatten` compose la pile en PNG — le document seul (`asDocument`) :
la vue d'un masque seul écartée, le texte qu'on tape dessiné — et rend ses octets de la fois
d'avant tant que rien de ce qui se dessine n'a changé (un nom, un verrou, un repère ne comptent
pas ; en PNG seulement, quelle que soit la qualité demandée : ⌘S et l'export PNG partagent les
mêmes octets) ; `oraDocument.ts` et `shared/domain/openRasterFile.ts` écrivent et lisent
l'OpenRaster dans la page — l'écriture à la main (`zipOf`), chaque en-tête portant son CRC, gardé
par octets d'une sauvegarde à l'autre (`crcOf`) : un calque qu'on n'a pas repeint n'est pas relu ;
la lecture par fflate.
`strokeAlong` est l'ajout de l'éditeur : un trait posé par appel, pour les agents.

Côté éditeur (`features/image/`), une image est tenue par chemin tant que son onglet est ouvert
(`stores/canvases.ts` : pile, historique, octets lus jusqu'à ce que le moteur les tienne, et une
génération par lecture du fichier ; `stores/canvasViews.ts` : vue, outil, pinceau). Le moteur
vit à part de l'onglet (`imageEngines.ts`), un par génération : l'onglet (`ImageEditor`,
`hooks/useImageEngine.ts`) l'affiche dans son élément, et quand le fichier bouge, l'entrée garde
sa génération et le même moteur passe dans l'onglet reposé (`CanvasEngine.rehost`). Un seul
registre, `canvasHosts.ts`, tient sa vie par génération, de sa construction à son arrêt quand sa
génération n'est plus tenue ; il le trouve et attend qu'il tienne tous les pixels avant une
sauvegarde ou un trait. Les ports (`pixelPort`, `guidePort`,
`layerPort`) changent ses gestes en commandes. Un geste (un glisser, un texte qu'on tape) est un
geste d'édition (`newEditGesture`, `core/gesture.ts`) ; `runCanvasCommand` (`stores/canvases.ts`)
ne fusionne une commande que dans l'entrée que le même geste vient de pousser, tant qu'elle est
la dernière : un ⌘-glisser du bloc ou un ⌘Z au milieu de la frappe ne coupe pas la frappe en une
étape par touche. Un réglage partiel (`setLayerText`,
`setLayerShape`) porte dans son id les champs qu'il règle, pour ne jamais fusionner avec un autre
champ. Enregistrer un JPG ou un WebP écrit un PNG à côté, et l'image le suit comme un renommage
(`followDocument`, le pas même d'un déplacement de fichiers) : historique, outil, couleurs, vue et
onglet compris ; `image.save` répond le chemin où elle vit — la source quand un onglet tient déjà
le PNG —, que lit la fermeture de l'onglet (`saveDocument`), et l'enregistrement suit l'image
(`followPicture`) après chaque attente, comme toute action : un renommage pendant qu'il attend
l'emmène. `imageFiles.ts` lit (la taille d'un PNG, d'un JPEG ou d'un WebP dans son
en-tête, `pictureSize.ts`, sans rien décoder ; le `.ora` à côté d'un PNG quand son
`mergedimage.png`, lu seul, est le PNG même), enregistre (et retire le `.ora` devenu périmé ; le
PNG n'est pas réécrit quand ses octets sont ceux qu'il a écrits là et que le fichier n'a pas bougé
depuis, sans quoi tout ce qui le porte le rechargerait) et relit ; le genre `image` de
`documentKinds.ts` expose l'enregistrement (`image.save`), l'abandon, l'état modifié, le
déplacement, la relecture et l'historique. Le `.ora` voyage avec son PNG dans le seul
déplacement de fichiers (`project/fileOps.ts`, `withCompanions`) : renommer, déplacer, la
corbeille et le retour ; et dans la copie (`copyWithCompanions`). Une seule règle dit si la place
est libre (`firstTaken`), lue sur le disque tel que le lot le laisse : un `.ora` qui attend déjà
là refuse tout le déplacement ou la copie, plutôt que de laisser les calques derrière ; une copie
dans un dossier prend un nom libre pour les deux. Un lot part par vagues (`inWaves`) : un fichier
qui arrive là où un autre du lot part attend qu'il soit parti (`B→C` puis `A→B`), chaque vague
notée, faite et suivie à part. `image.get` d'une image fermée ne dézippe que la pile du `.ora`
(`openRasterStackOf`).

Un seul genre de document, `image`, ouvre à la fois les images que l'éditeur peint (PNG, JPEG,
WebP, GIF, AVIF : `DECODED_PICTURE_EXTENSIONS`) et celles qu'il montre seulement (un film, un
`.ktx2`, un panorama `.hdr`). Un genre `picture` à part demanderait de partager entre deux genres
l'onglet, le Navigateur de contenu qui l'ouvre, les identifiants d'onglet déjà enregistrés et
l'aperçu : c'est remis à plus tard. En attendant, `isDecodedPicture` (`model/project.ts`) décide
en un seul endroit, lu par les points qui séparent les deux : l'onglet (`DocumentArea.tsx` :
l'éditeur ou la visionneuse), l'enregistrement et l'état modifié (`documentKinds.ts`), les
panneaux Calques, Détails et Texte (`panels.ts`, `frontPicture.ts`), les actions `image.*`
(`actionSupport.ts`, qui refusent une image qu'elles ne peignent pas) et la vignette du
Navigateur de contenu, qui est l'image même (`thumbnails.ts`).

Les masques (lot 3, `maskActions.ts`) suivent le même chemin : donner, appliquer et supprimer un
masque sont des commandes à moitié pixels (`commandsSurfaces.ts`) — le remplissage refait au
rétablissement, les surfaces gardées pour l'annulation, puisque le moteur ne garde pas un masque
parti — et l'inversion est un trait enregistré (`CanvasMasks.ts`). Le moteur peint le masque quand
l'outil le vise (`paintsMask`, `setPaintTarget`), en gris (`greyOf`), la gomme et Effacer dans le
gris de la couleur d'arrière-plan (`laidOn`) ; la vue « afficher seul » est un sprite du masque
posé sur l'image, sous les groupes du calque comme le masque qu'il porte (`surfaceMatrix`).

Le tampon, le flou et la netteté lisent leur surface à chaque touche du pinceau
(`beginSampling`, `sampledDab`) : la région sous la touche, recopiée dans une texture de travail
gardée le temps du trait (une texture ne se dessine pas dans elle-même), jamais la surface entière.
Le tampon pose ce qu'il lit par-dessus, sous le disque. Le flou et la netteté le passent par leur
filtre (`retouchFilter.ts`) puis le posent à la place de l'ancien : `ancien × (1 − m) + filtré × m`,
m le disque pondéré, en deux temps exacts en alpha prémultiplié — le disque en mode `erase`, puis le
filtré déjà multiplié par m en mode `add` ; ils lisent à chaque touche, et s'accumulent donc. Le
flou, comme le bord doux du pinceau, est un gaussien de l'éditeur en deux passes (`gaussian.ts`) et
non le `BlurFilter` de Pixi : sur un vrai GPU, celui-ci lit au-delà de ce qu'on lui donne (la marge
de la texture du pool où il dessine, vide ou périmée), ce qui mangeait l'alpha d'une bande du flou et
laissait des cadres autour d'un trait doux. Chaque échantillon y est borné à l'entrée.

Le verrou de transparence (`locked.alpha`, `keepsAlpha` sur la cible) passe par le seul endroit où
tout outil écrit des pixels (`layDown`) : la région touchée est lue avant l'écriture et après, puis
reposée en une passe — vidée (`erase`), et la couleur écrite, ramenée à pleine couverture par un
`ColorMatrixFilter`, posée sous un masque alpha qui montre la région d'avant : la couleur nouvelle à
l'alpha ancien (`Locking`, gardé le temps du geste). La gomme et Effacer y posent la couleur
d'arrière-plan (`laidOn`). Les modes de fusion sont ceux que
Pixi dessine, plus la teinte, que le moteur ajoute (`hueBlend.ts`) ; leur nom OpenRaster est dans
`canvasBlend.ts`.

Les calques de réglage vont plus loin qu'ADS, qui n'avait que quatre curseurs. Un réglage est un
filtre posé sur ce qui est dessous (`CanvasLayerTree.syncAdjustment`) : `layerFilters.ts` donne
le sien à chaque genre (`gradingFor`, selon sa famille dans `KIND_PASS`, la seule table qui les
range) — les quatre curseurs par `createAdjustFilter`, Niveaux,
Courbes, Inverser, Seuil et Postériser par une table de 256 tons (`toneTable`,
`adjustmentParams.ts`) lue dans le shader, Teinte/Saturation et Noir et blanc par leur shader ; les
uniformes ne sont réécrits que quand les réglages que le genre lit changent. Les réglages, les
quatre curseurs compris (de -100 à 100, l'exposition en IL), sont une seule donnée du calque
(`params`, lus par `readParams`, gardés dans le `.ora` ; un curseur enregistré avant dans la pile
d'ADS, `values`, y est relu) et une seule commande (`setLayerAdjustment`), que règle
`image.setAdjustment` (`adjustmentActions.ts`) pour tous les genres. `KIND_SETTINGS` dit ce que
chaque genre lit : le passage ne se redessine que sur eux, l'action refuse les autres champs,
`image.get` les rend (`settings`) et Détails les montre (`AdjustmentSettings.tsx`) ; l'éditeur de
courbe est le composant partagé `components/CurveField.tsx`, celui des particules et du feuillage.
Le gris d'une couleur, celui du Seuil comme celui d'un pinceau sur un masque (`greyOf`), est pesé
par `LUMA_WEIGHTS` (`color.ts`).

Les styles de calque sont l'ajout de l'éditeur (ADS n'en avait pas) : une donnée du calque
(`styles`, `LayerStyles` dans `canvasLayers.ts`), un style par genre, chacun portant tous les champs
et ne lisant que les siens (`STYLE_FIELDS`), comme les réglages ; leurs défauts, leurs intervalles
et le calcul des passes sont purs (`layerStyles.ts`). Une seule commande (`setLayerStyles`, nommée
par le genre et les champs réglés : un curseur tiré se fond en une étape), que posent
`image.setLayerStyle` et `image.removeLayerStyle` (`styleActions.ts`) ; les refus sont dans
`layerRules.ts` (`styleless`, `styleOn`, `unstyled`, `styleMissing`), lus par l'action, le menu
Image › Styles de calque et Détails › Styles (`LayerStylesSection.tsx`). Le `.ora` les garde dans
`studio`, relus champ par champ dans leurs bornes (`readStyles`) ; un style tracé rend un calque non
« simple » (`drawsPlain`), et un style éteint garde le `.ora` à ⌘S (`needsLayers`) : un PNG n'en
garderait rien.

Le moteur dessine le « look » de chaque calque stylé (`layerStyler.ts`) : une texture à la taille de
l'image, ses pixels et ses effets, que l'arbre montre à la place du sprite du calque (`attach`, le
nœud `styled` de `compositor.ts`), sous la fusion et l'opacité du calque. Dans l'espace de l'image
et non à l'écran : une ombre tombe du même côté quel que soit le calque tourné, et ⌘S, une fusion,
un aplatissement et le `.psd` lisent les pixels mêmes que l'écran montre. Il part de la source du
calque — ses pixels placés dans l'image, son masque découpé comme l'arbre le découpe, avec une marge
autour de l'image pour ce qui en dépasse (`styleMargin`, plafonnée à 512) — puis, selon les styles :
la distance de chaque pixel au bord du calque, par un remplissage par sauts (jump flood : les pixels
du bord marqués, puis log2 de la portée passes de 9 lectures, `jumpSteps`), que lisent le contour et
le grossi ; les caches (`matteOf` : la part de la taille grossie net, le reste flouté, d'un écart de
la moitié, comme le « Copier le CSS » de Photoshop), coupées à pleine taille ou déjà à demi-taille,
réduites de moitié jusqu'au niveau où le flou garde des prises espacées d'un pixel (`blurPlan` : un
écart de 2 à 4 pixels de ce niveau, ce que les réductions et l'agrandissement bilinéaire floutent
déjà retranché), floutées en travers puis en long ; enfin la composition, en une passe, dans l'ordre
de Photoshop. Elle compose deux régions séparées par l'alpha du calque, chacune relative à
elle-même, puis les additionne : dedans, les pixels à l'opacité du fond puis l'incrustation (les 24
modes de fusion du calque), la lueur interne, l'ombre interne et le contour intérieur ; dehors,
l'ombre portée, la lueur externe et le contour extérieur. Un pixel couvert à moitié reçoit la moitié
de chacune : un bord lissé garde sa couverture, sans l'anneau pâle que laisseraient le contour et
les pixels posés l'un sur l'autre. Chaque partie est gardée tant que ce qui l'a faite tient (`Look`)
: une couleur réglée ne refait que la composition, un trait refait tout, dans les textures déjà
tenues. Le moteur compose avant chaque image et chaque lecture (`refreshStyles` dans `render` et
`asDocument`, `lookOf` pour une fusion et le `.psd`), et ne refait rien tant que ni la pile ni un
pixel n'a changé (`refreshed`) : un panoramique, un zoom, un survol ne coûtent rien. Le look d'un
calque caché, ou dans un groupe caché, attend d'être montré ou lu. Taille de l'image met les tailles
et distances des styles à l'échelle (`scaledStyles`).

Les sept passes (`styleShaders.ts`, `stylePasses.ts`) sont des maillages Pixi (`Mesh`), un
quadrilatère à la taille de leur cible et un shader chacun — un filtre tracerait d'abord son nœud
dans une texture de la réserve de Pixi, arrondie à la puissance de deux (une source de 4128 pixels
en garderait une de 8192², 256 Mio) : chaque fragment est en GLSL ES 3.00 (`#version 300 es` en
tête, sans quoi Pixi le compile en GLSL ES 1.00), lit chaque texture par `texelFetch` à sa propre
taille et travaille en couleur droite, la source prémultipliée divisée par son alpha. Toutes sont
compilées et liées une fois sur le GPU avant la première (`failure`) : une qui échoue, et les
calques se dessinent sans leurs styles, le journal disant pourquoi avec les mots du compilateur —
jamais un calque vidé. Le `.psd` ne porte pas les effets de Photoshop (`lfx2`) : un calque stylé y
est son look, opacité du fond comprise, sur ce que ses effets couvrent (`styleReach` ;
`LayerPicture.styled`, `rasterized` dans la réponse d'`image.exportPsd`).

Plusieurs calques se choisissent comme les acteurs de l'Outliner : le même `Tree` et les mêmes
règles (`helpers/selection.ts`), ⇧ + flèche compris, que `Tree` porte pour toutes les listes. Le
choix est un état de session (`layers` de la session, `stores/canvasViews.ts`), jamais une étape :
`picksOf` le lit contre la pile et ne le garde que tant que son dernier calque est l'actif — un
ajout, une suppression ou un `image.selectLayers` d'un seul calque le ramène à l'actif seul ; le
même tableau revient tant que le choix ne change pas, si bien qu'une ligne de Calques ne se
redessine que pour elle-même. Les actions sur la
pile prennent `layerIds` (ou les calques choisis) et font une seule commande : plusieurs commandes
d'un calque réunies (`composed`), ou les commandes de plusieurs de `commandsStructure.ts` —
`groupLayers` d'où qu'ils viennent, `mergeLayers` (le moteur dessine chacun dans le plus bas,
`mergeLayersKeeping`), `moveBlock` pour un glisser de plusieurs lignes. `pickedInOrderOf` les met
dans l'ordre du dessin et laisse à un groupe choisi ce qu'il contient. Les refus de `layerRules.ts`
prennent l'ensemble et nomment le calque en cause (`Refused`) ; le menu Image les lit sur les
calques choisis. L'outil Déplacer emporte les calques choisis (`layerPort`) et les flèches les
décalent (`image.nudge`) du même pas dans l'image, chacun pris dans l'espace de ses groupes
(`movedBy`) : sous un groupe tourné, un pas à droite n'est pas un pas le long de son `x`. Un calque
verrouillé en position parmi eux, et rien ne bouge (`moveRefusal`, une seule phrase pour les deux).

Pivoter, retourner et rééchantillonner (`transformActions.ts`) passent par les commandes de
`commandsStructure.ts` : un quart de tour fait tourner les pixels par le moteur (`turnQuarter`,
port `turn`) et conjugue la place de chaque calque, groupes et calques des groupes compris — un
texte et une forme, redessinés depuis leur état, gardent leurs pixels et prennent le quart dans
leur angle, à tous les niveaux ; un demi-tour et une symétrie sont des échelles négatives posées sur le premier niveau (exactes, sans
rééchantillonnage) ; Taille de l'image redessine chaque surface à la nouvelle taille
(`resampleSurfaces`, `resampleKeeping`) et ne garde dans l'état que les positions ; les repères
suivent (`guidesThrough`). Un calque qui change de groupe garde sa place à l'écran : `hungUnder`
recompose sa transformation avec celles des groupes qu'il quitte et qu'il rejoint
(`levelMatrix`, `rehung`, `transformOf` dans `layerSpace.ts`). La grille de pixel art, la
densité, le mode colorimétrique et la profondeur d'ADS sont retirés : une texture de jeu n'en a
pas besoin.

Les vignettes de Calques viennent du moteur (`CanvasPictures.ts`) : chaque surface porte une
version, montée à chaque écriture de pixels (`wrote`) ; après un trait fini, un retour de pixels ou
une commande, il attend 200 ms de calme puis réduit à 48 px les seules surfaces écrites depuis
(`onThumbnails`) — les autres vignettes gardent le même objet. ⌘S lit la même version : une
surface que rien n'a touchée garde ses octets déjà encodés (`pixelSnapshots`), lâchés dès qu'elle
est écrite — un PNG seulement : un calque lu d'un JPEG est encodé, jamais rangé tel quel en
`data/….png`. Un texte et une forme, redessinés depuis leur état, n'y sont pas ; leurs masques si.
`stores/canvasViews.ts` garde les vignettes avec le reste de la session de l'image (`sessions` :
vue, outil, sélection, couleurs, vignettes).

L'export (`exportActions.ts`, `exportPicture.ts`) écrit à côté de l'image sous un nom libre : PNG,
JPEG et WebP sont encodés par le navigateur depuis la toile que le moteur extrait (`flatten`,
`encodedOf`), jamais en passant par un PNG, et le `.psd` est écrit sans bibliothèque (`shared/domain/psdDocument.ts` :
en-tête, calques en PackBits, nom unicode `luni`, clé de fusion de chacun des 24 modes, l'image
composée en dernier). Ses calques viennent du moteur (`layerPictures`, un générateur) : chacun placé
sous ses groupes (`placementOf`, le même placement que le pinceau, le champ de texte et le cadre
de l'outil Déplacement, dont une poignée tirée est ramenée sous les groupes du calque), coupé
par son masque (`maskedPixels`), lu sur la seule zone qu'il couvre dans le cadre, puis emballé
avant que le suivant soit lu ; l'image composée n'est lue qu'après eux, et les morceaux ne sont
joints qu'une fois, à la fin. Les groupes
sont dépliés, un calque de réglage n'est que dans la composition.

Les outils et les opérations (lot 2) suivent le même chemin. Chaque capacité est une action
`image.*` (`features/image/actions.ts`, `layerActions.ts`, `selectionActions.ts`,
`drawActions.ts`, l'aide commune dans `actionSupport.ts`) ; une modification est une commande, donc
une étape d'annulation. Une action prend le geste d'un champ (`editStep`) avant sa première
attente : un curseur tiré dans un panneau fait une seule étape. Les opérations dont les pixels
changent avec la pile — fusionner, aplatir, dupliquer, recadrer, redimensionner — sont l'ajout de
l'éditeur (`commandsSurfaces.ts`, `CanvasStructure.ts`, `structurePort.ts`) : la commande copie
d'abord les surfaces qu'elle va changer et les rend à l'annulation, et refait sa moitié pixels au
rétablissement ; chaque entrée a son propre id (son genre et un jeton), au nom duquel sont
gardées ses copies. Elles partent, avec les tuiles d'un trait, quand l'entrée quitte l'historique
sans être annulée — Abandonner l'historique, la limite de 100 pas (`releaseSteps`,
`canvasHosts.ts`) ; un calque retiré retrouve ses pixels par les surfaces que le moteur garde déjà.
Le cadre de recadrage part avec le moteur où il est tracé : une image relue n'en a plus.
ADS faisait la moitié pixels hors de l'historique : ⌘Z rendait le cadre d'un recadrage, pas ses
pixels. Un recadrage et une taille de zone de travail recoupent chaque surface là où se trouve sa
partie visible (`reframe.ts`) : un calque déplacé, ou dans un groupe déplacé, tourné ou mis à
l'échelle, garde exactement ce que le cadre montrait — par un décalage en pixels entiers quand il
suffit, sinon redessiné tel qu'il est vu ; un groupe garde sa place, sauf s'il porte un masque non
lié. Les sélections se combinent sur une grille (`selectionOps.ts` : ajouter, soustraire,
intersecter, inverser, déplacer), posée sur la seule zone que la combinaison peut changer — un
pixel par case jusqu'à 2048² cases, si bien qu'un petit cadre sur une image 8K reste au pixel près ;
elles restent un état de session, hors historique.

La colonne d'outils (`imageTools.ts`) et la barre d'options (`ImageToolOptions.tsx`) sont le
`Toolbar` partagé ; un outil armé est un identifiant (`selectEllipse`, `shapeStar`…) que
`engineToolOf` traduit pour le moteur. Le menu Image et les lignes de la fenêtre
(`imageMenus.ts`) portent chaque outil et chaque opération avec sa commande (`canvas.*`,
`commandRegistry.ts`) : l'onglet d'image tient la portée `canvas` (`holdFrontScope`) dès qu'il
est devant — pendant que l'image s'ouvre et qu'un texte se tape aussi : ⌘= zoome l'image, pas la
page —, que le seul écouteur de la page (`useGlobalShortcuts`) parcourt avant celles du niveau, et
ses touches passent par ces lignes (`commandAnswer`) : elles ne font rien là où la ligne est grisée.
Chaque opération sur la pile est écrite une fois avec son action et la règle par laquelle l'action
refuse (`PICTURE_OPERATIONS`, `layerRules.ts`) ; le menu Image, les verbes d'Édition d'une image
(`imageKeys.ts` : Dupliquer, Grouper, Dégrouper, Supprimer…) et le panneau Calques, ses boutons
comme ses menus, se grisent tous par `refusalAt` (`imageMenus.ts`) : d'abord l'image ouverte et
aucun texte en saisie — le texte en saisie ne compte que tant que son calque en est un de la pile
(`typingOf`) —, puis la règle. Annuler et Rétablir se grisent sur l'historique devant, lu
une fois (`frontHistory`, `historySources.ts`) : celui du document qui en garde un, celui de la
scène sur son onglet. Un genre porte aussi les titres de ses pas qu'aucune action ne nomme
(`DocumentHistory.titles` : un trait de pinceau, un calque tracé sur la toile). Toute touche,
quel que soit l'écouteur (la page, un document, une fenêtre, un panneau), suit un seul chemin,
`hearKey` (`shell/shortcuts.ts`) : les portées dans l'ordre, ce que garde le contrôle qui a le
focus, la répétition, puis la commande. Une touche simple agit depuis n'importe où sauf du
contrôle qui l'utilise : `takesKey` (`helpers/typing.ts`) donne toutes les touches à un champ de
texte ou une liste, Entrée et Espace à un bouton, une case, un carré de couleur, les flèches à un
curseur, un groupe radio, un arbre, un menu, Échap à un menu ouvert ; B depuis une ligne de
Calques arme le pinceau, mais les flèches de Calques ne déplacent jamais le calque. Une ligne
grisée laisse sa touche simple à la page (Entrée appuie le bouton qui a le focus) et ne garde que
son accord ⌘ (⌘R ne recharge pas la page). Un champ ne laisse passer que les accords dont il n'a
que faire (`reachesFromField`) : ceux de l'éditeur (⌘S) et ceux que leur commande déclare
(`fromField` : le zoom, les règles, les repères, le magnétisme et la grille d'une image) ; ⌘Z y
reste l'annulation du champ, et ⌘E n'y fusionne aucun calque. Une commande qui se répète tant
que sa touche est tenue le déclare (`repeats` : les décalages, les pas du pinceau, une image du
Sequencer) ; les autres partent une fois, ⌘D tenu dans le Navigateur de contenu compris. Chaque bascule des menus
porte sa coche, le store qu'elle lit, l'action et le champ qui la basculent (`MenuToggle`) ; une
ligne qui se grise déclare de même les stores que lit son refus (`follows`), et les surfaces de
l'onglet devant ceux de leurs verbes. Un menu ouvert suit ces stores (`entryFollows`) : une coche
bouge quand un agent la change, qu'elle soit de l'éditeur, du dock (Agrandir la vue) ou de la vue
d'une image (règles, repères, magnétisme, grille), le menu Image se réveille quand l'image a fini
de se lire, et Annuler après la modification d'un agent. Les panneaux
Calques, Détails (l'image puis le calque actif) et Texte sont déclarés pour une image
(`pictureDocument`, `panels.ts`) ; le panneau Texte vient devant quand l'outil Texte ou un calque
de texte est armé. Un texte se tape dans un champ posé sur la toile (`ImageText.tsx`).
Les couleurs de premier plan et d'arrière-plan sont un état de l'outil (`stores/canvasViews.ts`),
réglées au pied de la colonne (`ImageColors.tsx`). L'écran ne montre que le rectangle de l'image :
le monde est sous un conteneur masqué par ce rectangle (`screenClip`, `frameMask`), que
l'aplatissement ne traverse pas. Un texte ou une forme se dessine depuis son état : leur copie
dans un `.ora` n'est pas reversée à l'ouverture (`imageEngines.ts`), et un recadrage déplace leur
place avec le cadre (`reframed`).

## Les sons

Un son du projet (`.wav`, `.mp3`, `.ogg`, `.m4a`, `.flac`) s'ouvre dans l'éditeur de prise d'AI
Desktop Studio (`features/audio/`, onglet `audio:<chemin>`) : l'onde (wavesurfer), le vumètre et le
spectre, et les outils Rogner, Fondus, Normaliser, Couper les silences, A/B. Rien n'est écrit avant
« Appliquer » : la prise garde ses bornes et sa chaîne de retouches (`engines/audio/edits.ts`),
rejouées dans un worker sur le fichier décodé (`audioRender.ts`), avec un historique par fichier
(`audioEdits.ts`). « Appliquer » réécrit un `.wav` à son propre taux et efface la chaîne ;
« Enregistrer comme nouveau » écrit `<nom> (édité).wav` dans le dossier Audio. Chaque outil est une
action `audio.*`, qui marche sans onglet ouvert.

Le jeu les entend par Web Audio, le moteur n'ayant pas de son (`src/runtime/audio/`, sans React) :

- `attenuation.ts` : l'atténuation (formes, courbes, absorption de l'air), pure ;
- `pageContext.ts` : le contexte audio unique de la page (la vue, le Sequencer, l'éditeur de prise,
  le jeu), que la pause d'une partie suspend ; `soundBuffers.ts` : le décodeur et le cache uniques
  des sons, un décodage par version d'un fichier (l'URL porte sa révision), relu après
  « Appliquer » ou un fichier remplacé (`forgetSound`) ;
- `mixer.ts`, `pageMixer.ts` : les classes Master, Music, SFX, Voice sur le contexte unique de la
  page, réglées par Paramètres du projet › Audio (`project.audio`) et surchargées par `game.audio` ;
- `voice.ts` : un son qui joue, sa chaîne de nœuds ; `soundWorld.ts` : les sons d'un monde,
  l'écouteur sur la caméra, la concurrence des classes, les Volumes audio (réverbération, zones),
  l'occlusion ; `reverb.ts` : la pièce d'un volume ;
- `sessionSounds.ts`, `gameSounds.ts` : une partie (mode Jeu et jeu exporté), ses Sons ambiants et
  `game.sound`, `game.playSound`, `game.audio`.

Dans l'éditeur, `features/sound/viewportSounds.ts` dessine l'atténuation du Son ambiant
sélectionné (`engine/soundAids.ts`) et, Fenêtre › Son en temps réel allumé (`sound.setRealtime`),
fait entendre la scène depuis la caméra de la vue. Le Sequencer joue ses sons dans leur classe.
`sound.status` dit ce qui s'entend, dans la vue comme dans le jeu.

## Les interfaces (GUI)

Le format, la mise en page et le rendu sont ceux d'AI Desktop Studio, portés à l'identique :

- `src/shared/domain/ui*.ts` : le format `.ui.json` (types, lecture tolérante `uiFromPayload`,
  modèles, résolutions, schéma zod publié par `gui.schema`) ;
- `src/runtime/ui/` : l'arbre (`uiTree`), le solveur pur (`uiLayout`), le choix sous le pointeur
  (`uiPick`), le rendu DOM à plat (`domUiRenderer`), la mesure du texte (`canvasUiMeasure`) ;
- `src/engines/gui/guiCommands.ts` : les éditions annulables, `src/stores/gui.ts` : un historique
  par interface, à part de celui de la scène ;
- `src/features/gui/` : l'onglet (barre d'outils, page), l'Outliner et les Détails quand
  l'onglet est devant, les actions `gui.*`.

En jeu, `runtime/ui/guiLayer.ts` charge toutes les interfaces du jeu, ouvre celles de la scène
(`settings.gui`), lit les liaisons à chaque image, et répond au pointeur par `pickAt` (jamais par
le DOM) : `onUiAction` et les évènements `UiOpened`, `UiClosed`, `UiAction` déclarés par ADS.
L'export ajoute `game/gui.json` (la liste des interfaces) et `fonts/` (les polices embarquées).

## Les matières

Une matière ou une instance de matière est un `.mtlx` (MaterialX 1.39, le format d’ADS) : la partie
standard est écrite par l’écrivain d’ADS porté tel quel (`shared/domain/materialXFile.ts`), l’état
de l’éditeur (`model/materialAsset.ts`) voyage dans l’attribut du studio (`model/materialMtlx.ts`).

- `model/materialGraphEdits.ts` : les éditions pures du graphe (nœuds, fils, sorties,
  commentaires, réacheminements, copier-coller) ; `model/materialParameters.ts` : les paramètres
  d’une matière et les surcharges d’une instance ; `model/materialFunctions.ts` : une fonction de
  matière (un `.mtlx` de type `function`) aplatie dans le graphe qui l’appelle, ses nœuds nommés
  `appel/nœud` pour qu’une erreur retombe sur l’appel.
- `runtime/materialGraph.ts` : le graphe de l’éditeur en `MaterialGraph` du moteur (interrupteurs
  statiques résolus, paramètres donnés par `set`) ; `runtime/materialFiles.ts` : la chaîne
  d’instances résolue, le matériau construit une fois pour les porteurs (maillages, lampes) du même
  fichier et de la même face habillés ensemble, chaque construction tenue à part dans l’éditeur
  (`runtime/apartShare.ts`), et reconstruit quand un fichier de sa chaîne change
  (ses fonctions comprises) ; un script y change
  les paramètres d’un porteur seul (`wornMaterial`, `self.material`) ; une matière de post-process
  rejoint l’image par `wearBlendable` (`runtime/post.ts`). Le jeu exporté lit le `.mtlx` par
  `fetch`.
- `engine/materialNodePreviews.ts` : l’aperçu de chaque nœud, capturé dans le monde hors champ
  des vignettes (`engine/captureStage.ts`).
- Les onglets d’aperçu (matière, système de particules) posent leur sujet sur un même studio
  (`engine/previewStage.ts`) et ouvrent leur monde par `hooks/usePreviewWorld.ts` : une fois le
  canevas mesuré, rendu quand l’onglet ferme ou reste derrière dix secondes (un appareil WebGPU
  par monde).
- `features/material/` : le document (onglet), ses actions `material.*`, les Détails quand
  l’onglet est devant, et `materialLive.ts`, qui fait porter à la scène ce que l’éditeur tient,
  modifications non enregistrées comprises. Le document d’une matière ou d’une fonction est son
  graphe seul ; l’Aperçu (`MaterialPreviewPanel`, le même `MaterialPreviewStage` que le centre
  d’une instance), la Palette (`MaterialPalettePanel`, la liste du menu du clic droit,
  `usePaletteSearch` et `PaletteRows`) et les Statistiques (`MaterialStatsPanel`) sont des
  panneaux. Détails et les Statistiques lisent ce que le document a calculé (`materialReadout.ts`)
  plutôt que de compiler le graphe une seconde fois ; la Palette demande au graphe, par sa vue
  (`placeInGraph`), de poser un nœud au milieu de ce qu’il montre, le seul à connaître sa taille.
  Une matière sans graphe est dessinée avec son graphe de départ (`shownGraph` dans
  `MaterialDocument`) ; la première édition qui pose quelque chose dessus l’écrit (`growGraph` dans
  `actions.ts`, le même que `material.useGraph`). La scène ne reconstruit les porteurs d’une
  matière que si ce qu’elle dessine change (`drawnKeyOf`, `model/materialDrawn.ts`) : déplacer un
  nœud ou poser un commentaire ne reconstruit rien.
- `scripts/engine-material-graph.ts` écrit `public/engine/material-graph.json` (les nœuds, les
  sorties et les domaines, depuis les tables du moteur) et `public/engine/material-check.js` (le
  compilateur des graphes du moteur, pour nommer sur la page le nœud qu’il refuse).

## Les fichiers

`src/vfs/` offre une seule interface pour deux stockages :

- **OPFS** : le stockage privé du navigateur, utilisé par défaut ;
- **dossier réel** : un dossier du disque ouvert par File System Access.

Un projet a la disposition d'AI Desktop Studio : `.project.json` (le `MANIFEST_FILE` d'ADS ;
`project.json`, l'ancien nom, est encore lu), puis à la racine un dossier par
rôle, aux noms de `DEFAULT_ROLE_PATHS` d'ADS (`Scenes`, `Scripts`, `Images`, `Models`,
`Materials`, `Audio`, `GUI`, `Controls`, `Animations`), plus quatre rôles propres à l'éditeur,
`Sequences`, `Effects`, `Terrain` et `Data` (qu'ADS lit comme des dossiers ordinaires). Tous sont
posés à la création (`PROJECT_ROLES`, `layProjectRoles`) et ceux qui manquent à chaque ouverture
(`roleMigration.ts`, qui sort aussi les séquences de `Video` quand il n'y a qu'elles). Chaque
dossier de rôle porte le marqueur d'ADS (`ROLE_MARKER`, `.ai-desktop-studio-role`, qui
contient le rôle) : l'éditeur cherche un dossier par son rôle, comme ADS, et retombe sur le nom
par défaut quand aucun dossier ne le porte. Un dossier renommé ou déplacé garde donc son rôle, et
ADS reconnaît les dossiers de l'éditeur comme l'éditeur reconnaît les siens. Les rôles trouvés
sont gardés dans `.index/folder-roles.json`, un cache que la marche dans le projet refait quand il
ment. Tout chemin dont un segment commence par un point (manifeste, marqueurs, `.index/`) est caché des
listes, comme `isStudioPrivate` le fait chez ADS ; seule la corbeille `.trash` a sa vue.

Un fichier ne bouge que d'une façon, celle d'ADS (`project/fileOps.ts`, portage de
`main/project/fileOps.ts`) : renommer, glisser dans le Content Browser, `files.move`, la
corbeille et la restauration, la migration. `apply` fait chaque déplacement, `follow` passe ce
qui a bougé à `pathsChanged`, puis efface le journal. Ni l'OPFS ni un dossier choisi ne savent
renommer : chaque fichier est copié, relu et comparé avant que l'original parte, huit à la fois.
Le lot est écrit d'abord dans `.index/pending-files.ndjson`, le journal d'ADS (`fileJournal.ts`) ;
ADS l'écrit après son `rename`, l'éditeur avant, parce qu'un déplacement coupé en deux ne peut être
fini que par qui sait où il allait : l'ouverture suivante le finit (`finishMoves`). `pathsChanged`
réécrit les chemins enregistrés dans les seuls documents de l'éditeur (manifeste, scènes,
interfaces, cartes de commandes, graphes d'animation, séquences `.otio`, matériaux, systèmes de
particules, types de feuillage, réglages de compilation, profils de squelette, chaînes des scripts
`.ts`, `.collections.json` — les collections et favoris du Navigateur de contenu —, la corbeille
comprise), lus en UTF-8 strict. Chaque format a un seul codec de chemins (`storedPathCodec`,
`project/storedPaths.ts`), lu par la réécriture sur disque, par les Références et par le suivi en
mémoire : les trois ne peuvent plus diverger ; un fichier sous un dossier `native/` (le cache d'un modèle
compilé, dont le manifeste annonce la taille et l'empreinte de chaque objet) n'est jamais rouvert.
Un dossier est suivi par ce qu'il contient, jamais par son nom nu, qu'une étiquette peut écrire ;
un fichier jeté à la corbeille n'est pas suivi : ce qui le nomme garde son chemin, et une
restauration le rend entier. La scène ouverte suit de même, en un pas d'annulation, et chaque
document tenu (`features/shell/Document/documentFollow.ts`, sur la table des genres de documents
`features/document/documentKinds.ts`, l'`IO_BY_KIND` d'ADS) : ce qu'il tient — modifications et
historique — passe au nouveau chemin, son onglet avec lui, et les chemins qu'il cite suivent en un
pas d'annulation. Un document dont le fichier part à la corbeille garde son onglet, comme chez ADS.
Un changement de casse seule (`a.png` → `A.png`) est un renommage, jamais un doublon : sur un
dossier qui confond les casses (APFS, NTFS), il passe par un nom d'étape à côté, chaque moitié
reprise par le journal.

L'ancienne disposition (`Content/…`, `.level.json`) est migrée à l'ouverture du projet et à
l'import d'un `.zip`, en un lot de ces déplacements, puis `project.json` devient `.project.json`,
en dernier, une fois que rien n'est resté en arrière. Elle se reconnaît au manifeste, jamais aux
dossiers : l'ancien `project.json` seul, ou une scène de départ en `.level.json` ; un dossier
`Content/` créé aujourd'hui est laissé tel quel. Sa réécriture suit en plus les chemins de l'ancienne disposition ; elle ne touche
pas un chemin déjà nouveau, si bien qu'elle peut repasser sans rien abîmer. Le Journal de sortie dit
ce qui a été migré. Après coup, une action dont un chemin `Content/…` ou `.level.json` ne mène à
rien répond par une erreur qui donne le chemin nouveau.

Un service worker sert `/@project/<chemin>` à partir des octets que la page lui donne, ce qui
permet au moteur de charger textures et modèles par URL. Le registre des projets est dans
IndexedDB.

## Les langues

Le français et l'anglais s'écrivent à la main (`src/i18n/{fr,en}/<section>.json`). Les treize
autres langues sont construites par `scripts/i18n/assemble.ts` (`pnpm i18n:assemble`), qui écrit
aussi les `index.ts` de chaque langue ; on ne les modifie à la main que pour corriger une
traduction.

**Les fichiers construits sont la mémoire de traduction.** À côté d'eux, `scripts/i18n/sources.json`
garde, pour chaque ligne, l'empreinte courte (6 caractères du SHA-256) de l'anglais et du français
dont ses traductions ont été faites. À chaque assemblage, une ligne prend, dans l'ordre :

1. sa traduction actuelle, quand l'empreinte enregistrée est celle d'aujourd'hui : une ligne
   corrigée à la main garde sa correction ;
2. la traduction d'AI Desktop Studio, quand ADS a la même clé avec le même anglais et le même
   français — un point de départ pour une ligne nouvelle, plus une règle (l'éditeur suit sa
   propre voie) ;
3. la traduction d'ADS du même couple anglais + français, sous une autre clé ;
4. la sortie vérifiée d'un traducteur, quand une passe est appliquée ;
5. sinon l'anglais, noté « en attente » (`pending`) : `allLanguages.test.ts` le signale.

Une ligne dont le français ou l'anglais change retombe donc seule en anglais, dans les treize
langues. Sa traduction est mise de côté (`stale`) : la passe suivante la montre au traducteur
(`before`), et elle revient d'elle-même si le texte d'origine revient. L'assemblage tient aussi
`src/i18n/englishCognates.testFixtures.ts` : il y nomme les lignes traduites qui reprennent le mot
anglais (un emprunt accepté par le vérificateur, ou celui d'ADS), jamais une ligne en attente.

Pour traduire des lignes nouvelles :

1. écrire la clé en français et en anglais, jamais dans les autres langues ;
2. `pnpm i18n:assemble` : les treize langues reçoivent l'anglais, le typecheck reste vert, et
   `allLanguages.test.ts` liste les lignes à traduire ;
3. `pnpm i18n:round` : écrit `.i18n-round/` (hors git), les lignes en attente de chaque langue en
   parties d'environ 4 200 caractères, chacune avec le glossaire (`scripts/i18n/glossary.json`), les
   lignes voisines déjà traduites et l'ancienne traduction ; une passe en cours n'est jamais
   écrasée (sauf `--force`) ;
4. traduire : un sous-agent **Haiku** par langue et par partie (la règle de l'auteur), avec pour
   consigne « Lis `scripts/i18n/TRANSLATOR.md`, puis traduis `.i18n-round/parts/<lang>/<part>.json` ».
   Il écrit `.i18n-round/out/<lang>/<part>.json` et relance `node scripts/i18n/check.ts <lang>
<part>` jusqu'à `0 missing, 0 problems` ;
5. `pnpm i18n:check all` : une ligne par partie ;
6. `pnpm i18n:apply` : prend chaque partie sans problème (guillemets ramenés au style de la
   langue), assemble et enregistre les empreintes. Quand tout est passé, `.i18n-round/` est
   supprimé ; sinon les parties refusées restent, à reprendre puis à réappliquer ;
7. `npx vitest run src/i18n src/*.i18n.test.ts` et `pnpm typecheck`.

Pour corriger une ligne déjà traduite dont le français n'a pas bougé (une relecture l'a trouvée
fausse) : `pnpm i18n:round --keys <clé,clé…> --langs <langue,langue…> --why "<ce qui ne va pas>"`
(toutes les langues sans `--langs`), ou `--redo <fichier.json>` pour plusieurs groupes
`[{ "keys": […], "langs": […], "why": "…" }]`. Cette passe de relecture ne contient que ces lignes,
chacune avec sa traduction actuelle et la note (`redo`) ; la suite est la même (traduire,
`i18n:check`, `i18n:apply`), et la sortie vérifiée remplace la traduction, que l'assemblage suivant
garde. Une clé qu'ADS a avec le même anglais et le même français est refusée : c'est dans ADS
qu'elle se corrige. Avec `--round <dossier>`, elle ne gêne pas une passe en cours.

Les gardes sont `src/i18n/allLanguages.test.ts` (aucune ligne restée en anglais, mêmes
`{{trous}}`, toutes les formes du pluriel, pas de guillemet ASCII), `bundles.test.ts`,
`sections.test.ts`, `src/known-keys.i18n.test.ts`, `src/dynamic-keys.i18n.test.ts` et
`src/no-hardcoded-text.test.ts`.

Les scripts prennent `--dir <dossier i18n>`, `--memory <sources.json>` et `--round <dossier>` pour
travailler sur une copie. Si `sources.json` était perdu, `assemble.ts --seed` le refait depuis les
fichiers construits : chaque ligne actuelle compte pour traduite, sauf celle qui reste en anglais
sans que `englishCognates.testFixtures.ts` la nomme.

## L'IA

`bridge/` est un serveur Node (`pnpm bridge`) :

- **pour les IA** : MCP en HTTP sur 127.0.0.1:5198, ou en stdio (`pnpm mcp`) ;
- **pour l'éditeur** : une WebSocket sur laquelle la page exécute les actions ;
- **compilateur natif** : il lance les compilations de modèles qu'on lui confie, ou que la page ne
  peut pas faire elle-même.

Dans le navigateur, `src/mcp/webmcp.ts` enregistre les mêmes actions auprès de WebMCP quand le
navigateur le propose, et expose toujours `window.trillion3d`.
