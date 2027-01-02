# Piloter l’éditeur avec un agent IA (MCP)

Tout ce que sait faire Trillion3D Editor est une **action**, et chaque action est un outil MCP
(`level.addActor` → `level_addActor`). Un agent les atteint par le **pont MCP** : un petit
processus Node, sur votre machine, entre l’agent et la page de l’éditeur.
Une action renommée répond encore à son ancien nom, d’action ou d’outil (`physicsAsset.create`
et `physicsAsset_create` sont `ragdollAsset.create`) : un agent qui les a gardés n’est pas perdu.

```
agent ──MCP──▶ pont (127.0.0.1:5198) ──WebSocket──▶ page de l’éditeur (localhost:5199) ──▶ actions
```

Le pont n’écoute que sur l’interface locale (loopback). La page de l’éditeur s’y connecte seule
et réessaie discrètement ; la barre d’état affiche **IA connectée** une fois reliée. Sans pont, le
navigateur note chaque essai manqué dans sa console : un clic sur l’état IA de la barre d’état,
puis décocher **Connecter Claude** (le même choix que Réglages › Point d’entrée (MCP)), et la page
cesse de chercher. Recoché, elle cherche de nouveau, tout de suite.

## 1. Lancer l’éditeur et le pont

```sh
pnpm dev       # l’éditeur, http://localhost:5199 (à ouvrir dans Chrome ou Edge : WebGPU)
pnpm bridge    # le pont, MCP sur http://127.0.0.1:5198/mcp
```

`pnpm bridge` affiche ses adresses et s’il a trouvé le compilateur de modèles. Inutile de le
lancer quand l’agent démarre lui-même le pont en stdio (`pnpm mcp`, plus bas).

## 2. Connecter un agent

Écrivez `127.0.0.1`, pas `localhost` : le pont n’écoute pas en IPv6.

### Claude Code

En HTTP, avec `pnpm bridge` lancé :

```sh
claude mcp add --transport http trillion3d http://127.0.0.1:5198/mcp
```

Ou en stdio : Claude Code démarre le pont lui-même. Node 22.18 ou plus exécute le TypeScript
directement :

```sh
claude mcp add trillion3d -- node /chemin/vers/Trillion3D-Editor/bridge/server.ts --stdio
```

Si un autre pont occupe déjà le port (un `pnpm bridge`, ou une deuxième session Claude Code), le
processus stdio relaie vers lui, et reprend le port si ce pont s’arrête.

### Claude Desktop

Dans `claude_desktop_config.json` (Réglages › Développeur › Modifier la config) :

```json
{
  "mcpServers": {
    "trillion3d": {
      "command": "node",
      "args": ["/chemin/vers/Trillion3D-Editor/bridge/server.ts", "--stdio"]
    }
  }
}
```

Claude Desktop ne lit pas le `PATH` de votre terminal. S’il lance un Node trop ancien, mettez le
chemin complet donné par `which node` dans `command`.

### Cursor et les autres clients

Streamable HTTP (`.cursor/mcp.json`, ou l’équivalent de votre client) :

```json
{ "mcpServers": { "trillion3d": { "url": "http://127.0.0.1:5198/mcp" } } }
```

La forme stdio ci-dessus (`command` + `args`) marche aussi dans tout client qui lance ses serveurs.

### Agents dans le navigateur

La page offre aussi chaque action à un agent qui tourne dans le navigateur :

- **WebMCP** : si le navigateur a `document.modelContext` (ou l’ancien `navigator.modelContext`),
  chaque action y est enregistrée comme outil WebMCP.
- **`window.trillion3d`**, toujours présent, pour les agents d’automatisation qui exécutent du
  script dans la page : `trillion3d.listActions()` et
  `await trillion3d.runAction('level.addActor', { kind: 'mesh', shape: 'box' })`.

## L’éditeur publié sur un site

Publié, l’éditeur n’est que des fichiers statiques : chaque visiteur l’ouvre dans son navigateur,
et son propre Claude le pilote par un pont qui tourne sur **son** ordinateur. Le site ne reçoit
rien, et un visiteur sans Claude n’en voit aucune trace.

1. Dans l’éditeur publié, **Aide › Connecter une IA** affiche la commande à copier. Elle porte
   déjà l’adresse du site, prise sur la page elle-même :

   ```sh
   claude mcp add trillion3d -- npx -y @pasquelin/trillion3d-mcp --stdio --origin <adresse du site>
   ```

2. La coller une fois dans un terminal : Claude Code saura démarrer le pont.
3. Activer **Connecter Claude** dans la même fenêtre. Le choix est gardé par le navigateur ; tant
   qu’il est éteint, la page ne cherche aucun pont.

Le pont n’accepte que les pages des adresses données par `--origin` (et le serveur de
développement) : un autre site ouvert dans le navigateur ne peut pas s’y brancher. Chrome peut
demander une fois l’autorisation d’accès au réseau local, puisque la page joint `127.0.0.1`.

Le paquet se construit avec `pnpm bridge:package` (`packages/trillion3d-mcp/`) ; sa publication
sur npm se fait à la main.

## 3. Ce que voit l’agent

- Chaque action de l’éditeur, avec son schéma JSON, sa description et son risque
  (`read`, `edit`, `files`, `destructive` ; les fichiers supprimés vont dans `.trash/`).
- `bridge_status` : un éditeur est-il connecté, son projet, combien d’outils il offre, et si le
  compilateur de modèles a été trouvé.
- `bridge_editor_url` : l’adresse de l’éditeur ; `{"open": true}` l’ouvre dans le navigateur.
- Des chemins de projet, sans `/` en tête, dans la disposition d’AI Desktop Studio : les dossiers
  à la racine (`Scenes/Main.scene.json`, `Scripts/Rotator.ts`, `Images/brique.png`,
  `GUI/HUD.ui.json`, `Controls/character.input.json`, `Animations/character.anim.json`), chacun
  trouvé par son rôle s’il a été renommé. Les actions `level.*` gardent leur nom et portent sur
  la scène (un fichier `.scene.json`). Un ancien chemin (`Content/…`, `.level.json`) qui ne mène
  plus à rien reçoit une erreur qui donne le nouveau. Un `files.move` fait suivre chaque
  document qui nomme le fichier déplacé (scènes, interfaces, cartes de commandes, graphes,
  `.compile.json` d’un modèle, manifeste, chaînes des scripts) ; `followed` les liste. Un
  document ouvert suit son fichier, onglet, modifications et historique compris. `from` peut
  lister plusieurs chemins, déplacés ensemble dans le dossier `to` en un seul lot.
- Les onglets du centre : `editor.state` les liste (`documents` : type, chemin, titre, travail
  non enregistré). `editor.closeDocument {path, kind?, others?}` en ferme un (`"level"` pour la
  scène, `kind` pour une vue d’un fichier ouvert deux fois, `others: true` pour tous les autres).
  Un onglet modifié n’est jamais fermé en silence : l’agent passe `saveFirst` ou `discardUnsaved`,
  sinon l’appel est refusé et rien ne se ferme. Deux vues modifiées d’un même fichier parmi les
  onglets à fermer (sans `kind`, ou avec `others: true`) sont refusées : enregistrées l’une après
  l’autre, la seconde écrirait sur la première ; on les ferme une à une, avec `kind`.
  La réponse donne `closed`, `open` et, pour un onglet parti entre-temps, `notes`. Toute action
  qui prend `saveFirst` / `discardUnsaved` est au moins de risque `files`.
- Un zip de projet : `project.importZip {base64, into}`. `into: "new"` (par défaut) en fait un
  nouveau projet, ouvert à la place de celui-ci ; `into: "open"` range ses fichiers dans le projet
  ouvert, qui reste ouvert avec ses réglages et son travail non enregistré : chaque fichier dans le
  dossier du même rôle (`Scenes`, `Models`…), sans le manifeste, les marqueurs de rôle ni les
  collections du zip. Rien n’est écrasé : un nom déjà pris reçoit un numéro (`lamp 2.glb`, avec
  son dossier de modèle `lamp 2`) et les scènes du zip suivent. Dans les deux cas, les modèles
  que ses scènes nomment sont ensuite compilés (`compile.prepare`) ; la réponse les donne dans
  `models`. Une personne qui dépose un zip de projet, ou passe par **Fichier › Importer un
  projet (.zip)**, se voit poser la question.

Bons premiers appels : `editor_state`, `editor_listActions`, `project_templates`. L’agent vérifie
son travail avec `viewport_screenshot`, qui renvoie une image. Une action refusée répond par une
erreur d’outil qui donne la raison, en anglais. Chaque action lancée par un agent est écrite dans le
journal (Output Log) de l’éditeur.

`viewport_referenceImage { width?, height?, samples? }` dessine l’image de référence de la vue et
l’enregistre en PNG dans le dossier des images. Chaque pixel est la moyenne de `samples`² images
entières (`samples` vaut 8 par défaut) ; la réponse donne ce total dans `samplesPerPixel`. Un côté
demandé seul garde la forme de la vue. Le dessin attend que tout le niveau soit chargé. Il prend
jusqu’à plusieurs minutes. Un dessin long répond `{ taskId }` : `task_wait` le suit,
`task_cancelLocalTask` l’arrête. Ouvrir un projet, même le même, l’arrête aussi.

Sans page connectée, l’agent voit quand même la liste complète des outils (le pont garde la
dernière vue dans `bridge/.cache/`), et chaque appel répond comment ouvrir l’éditeur. Une page en
train de se recharger est attendue jusqu’à 5 secondes.

## Un seul éditeur à la fois

Le pont pilote une seule page. La dernière ouverte le prend, la précédente se tait jusqu’à ce que
vous y reveniez. Un onglet en arrière-plan ne prend jamais le pont à un onglet visible : quand tous
les onglets se rechargent ensemble, le visible le garde.

Pour un deuxième éditeur avec son propre pont, donnez un autre port au pont et le même à la page :

```sh
T3D_BRIDGE_PORT=5298 pnpm bridge
# puis ouvrez http://localhost:5199/?bridgePort=5298
```

## Compilation des modèles

L’éditeur transforme les `.glb`, `.gltf`, `.fbx`, `.obj`, `.usd`/`.usdz`, `.blend` et autres
modèles du projet au format streamé du moteur. **Par défaut, la page compile elle-même**, sans
pont : le compilateur du moteur construit en WebAssembly (`prepareInBrowser`), téléchargé à la
première compilation, ses HLOD cuits sur le WebGPU de la page. Le pont lance le compilateur natif
`trillion3d-compiler` quand on le lui demande (`runner: "bridge"`), ou à la place de la page
quand elle ne peut pas : éditeur publié sans le module, page non isolée, HLOD sans WebGPU,
mémoire de la page (3,5 Go) ou GPU insuffisants. Le journal du travail dit pourquoi. Le pont
cherche le compilateur natif dans `TRILLION3D_COMPILER_BIN`, puis dans le dépôt Trillion3D nommé
par `package.json` (`trillion3d.repository`, construit là-bas avec `pnpm run build:native`).

- Actions : `compile.model {path, options?, place?, runner?}` (rend la main aussitôt avec l’id du
  travail),
  `compile.wait`, `compile.jobs`, `compile.cancel`, `compile.retry`, `compile.options` (toutes les
  options, tirées du `COMPILER_OPTIONS_SCHEMA` du moteur), `compile.getDefaults` et
  `compile.setDefaults` (les options par défaut du projet, dans `.project.json`, clé `compiler`).
- Modèles manquants : `compile.prepare {scope: "level" | "project"}` compile chaque modèle que la
  scène ouverte (ou chaque scène du projet) nomme et dont le projet n’a pas de compilation — un
  projet importé en zip n’apporte que les sources (`Models/Lamp.glb`), pas les dossiers compilés
  (`Models/Lamp/native/full/manifest.json`). La source est celle que la dernière compilation a
  notée dans `.compile.json`, sinon le fichier modèle du nom du dossier, à côté de lui ou dedans.
  Les compilations s’enchaînent en une tâche (`task.wait`), les modèles les plus utilisés d’abord,
  sous la fenêtre **Préparation des modèles** ; chaque modèle apparaît dans la scène dès qu’il est
  compilé. Ouvrir une scène le fait pour ses modèles, `project.importZip` pour tout le projet.
  Répond `task` (null si rien ne manquait), `jobs`, `unsourced` (sans source dans le projet) et
  `refused` (compilations refusées, avec la raison).
- Réglages par modèle (les réglages de World Grid et les HLOD Layers, pour un
  modèle) : `compile.getModelSettings` et `compile.setModelSettings` (ses options propres, dans
  `<dossier du modèle>/.compile.json`, chacune remplaçant l’option entière du projet),
  `compile.setHlodLayers` et `compile.renameHlodLayer` (ses couches HLOD), `compile.setPartitionGrids`
  et `compile.renameGrid` (ses grilles de chargement), `compile.listObjects` et
  `compile.setObjectSettings` (chaque objet, quel que soit le format de la source, par le nom de
  son nœud ou par son rang `index` s’il n’a pas de nom à lui seul : couche HLOD, inclusion,
  tel quel, chargement par zones, grille, distances, champ lointain) et `compile.rebuild` (le
  « Build HLODs » pour ce modèle). Un modèle se désigne par son dossier, un fichier dedans ou
  sa source. `model.open` ouvre un modèle glTF comme une scène, dans son onglet : ses nœuds y
  sont des acteurs, édités par les actions de la scène ; `mode` l'ouvre dans un de ses modes
  (`editor.setMode` : `select` son maillage, `skeleton`, `animation`, `sculpt`). En mode
  Animation, les actions `character.*` y montrent et y reciblent des mouvements, en nommant le
  modèle par son fichier glTF. `runtimeGrid` prend aussi un palier
  (`VeryNear`, `Near`, `Medium`, `Far`, `VeryFar`, `Horizon`, `Distant`), qui devient une grille.
- Chargement et HLOD d’une scène : les couches HLOD sont des fichiers `.hlod.json`
  (`hlodLayer.list`, `hlodLayer.get`, `hlodLayer.create`, `hlodLayer.createChain` — la chaîne par
  défaut du moteur —, `hlodLayer.set`, `hlodLayer.update`, `hlodLayer.save`, `hlodLayer.undo`,
  `hlodLayer.redo`) ; `level.getPartition`, `level.setDefaultHlodLayer` (la couche par défaut de
  la scène), `level.setHlodForever` (la dernière maquette à l’infini), `level.setPartitionGrids` et
  `level.renamePartitionGrid` (ses distances de chargement), `level.setActorPartition` (la distance
  d’un acteur, un palier compris, toujours chargé, sa couche par son chemin, ses distances
  d’affichage). `level.buildHlod` construit les HLOD de la scène : ses acteurs modèles compilés en
  un seul monde (`.t3dworld`), un découpage et une chaîne de maquettes pour tous les bâtiments,
  écrit dans `<dossier de la scène>/<nom>_HLOD/` ; il répond tout de suite avec le travail
  (`compile.wait`) et `leftOut`, les acteurs laissés dehors avec la raison. La vue d’édition
  dessine ce monde à la place des acteurs tant qu’aucun n’a changé. `viewport.showHlodLevel
{level}` force un niveau partout dans la vue ; `{level, actor}` montre la seule maquette de cet
  acteur, sur la cellule du monde construit qui le tient (`standIn` dit si elle existe).
- Les longs travaux de l’éditeur lui-même (un export de ciel) : `skybox.export` répond en 50 s au
  plus, sinon avec `{ taskId }` ; `task.wait {taskId, seconds}` attend au plus 50 s et répond où
  en est le travail, `tasks.list` liste ceux en cours et `task.cancelLocalTask {taskId}` en arrête
  un (ce qui est déjà écrit reste).
- Le résultat va dans `Models/<Nom>/` ; son `native/<scope>/manifest.json` est la `source`
  d’un acteur modèle : `level.addActor {"kind": "model", "patch": {"source": "…/manifest.json"}}`,
  ou `place: true` sur `compile.model`.
- Dans l’éditeur : la fenêtre **Compilation** (travaux, progression, journal, annuler, relancer) et
  la fenêtre **Options du compilateur**.

Dans la page, la source et ses fichiers voisins sont lus dans le projet, le dossier compilé
précédent est rendu au compilateur (ce qui n’a pas changé est gardé) et seuls les fichiers
changés sont écrits. Sur le pont, la page envoie les fichiers source, le compilateur y tourne et
la page rapatrie les fichiers compilés. Les deux écrivent le même `native/full/manifest.json`, un
travail à la fois. `compile.jobs` donne `runner` (`page` ou `bridge`) et, pour la page,
`peakMemoryBytes`. Une page qui se ferme annule ses travaux.

Le module de la page (`trillion3d-compiler.wasm`, 17 Mo) n’est pas versionné par le moteur :
`pnpm engine:build` le prend dans `TRILLION3D_COMPILER_WASM`, `.engine/` ou le dépôt du moteur, le
vérifie contre le commit épinglé et refuse un module absent ou d’un autre commit.
`TRILLION3D_COMPILER_WASM=none` publie l’éditeur sans lui ; les modèles passent alors par le pont.
Un site qui publie l’éditeur doit envoyer `Cross-Origin-Opener-Policy: same-origin` et
`Cross-Origin-Embedder-Policy: credentialless` (ou `require-corp`), comme le serveur de
développement.

## Modules du moteur

Les fonctions du moteur sont des modules, allumés ou éteints pour tout le projet (Édition ›
Modules…, écrit dans `.project.json` sous `modules` : seul un module éteint y figure). Le moteur en
liste aujourd'hui cinq : le ciel, les statistiques, la physique, les particules et le paysage.
L'éditeur suit déjà, par leur nom, quatre autres : l'animation (`animation`), l'audio (`audio`),
les effets d'image (`effects`) et le feuillage (`foliage`). `modules.list` ne les rend qu'une fois
le moteur publié avec eux, et `modules.set` refuse un nom que le moteur n'a pas.

- `modules.list` (lecture) : pour chaque module, dans l’ordre du moteur, `name`, `summary`,
  `requires`, `requiredBy`, `enabled` et `uses`, ce que les scènes et les fichiers du projet en
  contiennent, compté sur toutes les scènes (pour la physique : `bodies`, `constraints`,
  `machines`, `ragdolls`, `ragdollAssets`, `characters` ; le ciel : `skies`, `hungSkies`, `skyFiles` ;
  les particules : `effects`, `particleSystems` ; le paysage : `landscapes`, `scatters`, `grass` ;
  l'animation : `sequencePlayers`, `sequences`, `animatedModels`, `animationGraphs`, `motions`,
  `filmCameras` ; l'audio : `ambientSounds`, `audioVolumes`, `soundFiles` ; le brouillard : `fogSpheres` ;
  les réflexions planes : `mirrors` ; les captures de réflexion : `cubeCaptures` ;
  l'eau : `waters`, `waterExclusions` ;
  les effets d'image : `bloomScenes`, `blurScenes`, `focusScenes`, `focusCameras` ; le feuillage : `plantedScenes`, `unplantedScenes`, `foliageTypes`).
- `modules.set {name, enabled, withDependents?, acknowledgeUse?, saveFirst?, discardUnsaved?}`
  (risque `files`). Allumer rallume aussi les modules qu’il demande. Éteindre est refusé, avec la
  raison, tant que des modules encore allumés le demandent (sauf `withDependents: true`, qui les
  éteint avec lui) et tant que le projet l’utilise, décomptes à l’appui (sauf `acknowledgeUse:
true`). Les onglets ouverts de ses documents (une ressource physique, un ciel, un système de particules, un
  graphe d'animation, une séquence, une prise de son) sont fermés ; un onglet
  qui porte un travail non enregistré est refusé, et rien ne se ferme, sauf `saveFirst` (enregistre
  puis ferme) ou `discardUnsaved` (abandonne). Rien n’est supprimé : ce que le projet contient du
  module reste enregistré et revient en le rallumant ; les onglets ne se rouvrent pas. La réponse
  donne le mot écrit pour chaque module touché : `true` allumé, `false` éteint.
- **Une action d’un module éteint est refusée** (elle reste dans la liste), par une erreur qui dit
  que le module est éteint pour ce projet et comment le rallumer : `modules.set { "name": "…",
"enabled": true }`. Cela vaut aussi pour `level.addActor` / `level.updateActor` (la sorte ou les
  champs d’un module éteint), `level.duplicate` / `level.paste` (un acteur d’une sorte du module), `levelSequence.spawn` / `updateSpawn` (un effet de particules), les actions `particleSystem.*`,
  `terrain.*` et `foliage.addGrass` / `updateGrass` / `removeGrass` (celles de l’herbe, qui est du
  paysage), ce qui juge le feuillage posé contre le sol d’une scène qui a un terrain
  (`foliage.reapply`, `foliage.resimulate`, `foliage.select` en mode `invalid`,
  `foliage.transformSelected` avec `snapToGround`), `engine.setActorFields` (les champs d’un corps,
  d’un véhicule) et l’ouverture d’un panneau ou d’un fichier du module. Les modules ajoutés :
  - l’animation refuse les `levelSequence.*`, les `animationGraph.*`, les notifications d’un
    mouvement, `model.open` en mode Animation, les champs d’animation de `level.addActor` /
    `updateActor` (`animation`, `animator`, `cine` et la mise au point d’une caméra), le Lecteur de
    séquence, `project.update` sur `game.startSequence`, et `gui.addElement` / `gui.updateElement`
    qui écrivent le clic « jouer une séquence » (`playSequence`) d’un bouton, `gui.duplicateElements`
    qui le copient ; elle laisse un
    script demander une séquence : `game.sequence` et `game.playSequence` rendent alors une poignée
    immobile, jamais `null` ;
  - l’audio refuse tous les `sound.*` et `audio.*` et les actions de la rangée audio de l'éditeur de séquences
    (clips de son) ; `game.sound` et `game.playSound` restent appelables et ne font rien ;
  - les effets d’image refusent `level.updateSettings` quand son `post` change ou retire le halo
    (`bloom`, `bloomKernel`), le flou de mouvement (`motionBlur`) ou la profondeur de champ (`depthOfField`) — l’exposition, la courbe, la vignette, la
    netteté et les matières ne sont pas concernées —, et les champs de profondeur de champ d’une
    caméra, qui demandent aussi l’animation ;
  - le feuillage refuse les actions du mode Feuillage, sauf l’herbe (au paysage) ; `foliage.list`
    n’est refusée que si le feuillage et le paysage sont tous deux éteints, et ne rend que l’herbe
    quand seul le feuillage l’est ;
  - `engine.setSettings` lit le module de chaque famille dans le schéma du moteur
    (`engine.schema`, `families[].module`) et refuse l’appel dès qu’un de ses champs est d’une
    famille dont le module est éteint (la qualité du ciel, par exemple).

  Une scène garde ce qu’elle contient du module.

## Bibliothèque de modèles

`library.list { kind?, family?, search? }` liste les modèles de départ, sans remplir le contexte de
l'agent : sans rien, chaque type, ses familles et leurs comptes ; avec `kind`, l'id et le nom de chaque
modèle du type ; avec `family` ou `search`, les modèles trouvés et ce que chacun fait. Chaque type donne
l'action qui le crée (`{ action: "particleSystem.create", field: "template" }`). Sans `name`, l'action
nomme le fichier d'après son modèle, dans la langue de l'éditeur (« Explosion moyenne », puis
« Explosion moyenne-2 »), comme le fait une tuile. Cherchez plutôt que de construire : un flash de tir, une pluie sur l'objectif,
un travelling ou un HUD de jeu de tir existent déjà.

## Tables de données

Une table (`Data/*.table.json`) a des lignes nommées et des colonnes typées (`text`, `number`,
`boolean`, `color`, `asset`) ; `Name`, la première colonne, porte la clé de chaque ligne. Un script
la lit avec `game.data`. `dataTable_create` { template: `empty` | `items` | `enemies` } la crée,
`dataTable_list` et `dataTable_get` la lisent. `dataTable_addRow`, `setRow`, `renameRow`,
`removeRow`, `moveRow`, `addColumn`, `setColumn`, `removeColumn` et `set` sont chacune une étape que
`dataTable_undo` et `dataTable_redo` défont et refont ; `dataTable_save` écrit le fichier. Un nom en
double, une valeur du mauvais type, le retrait de `Name` sont refusés, avec la raison.

`dataTable_importCsv` { csv | from } remplace les lignes : la première ligne porte les noms des
colonnes, et une colonne inconnue ou absente refuse tout l'import en disant laquelle.
`dataTable_exportCsv` { to? } répond par le texte, et l'écrit dans un nouveau fichier avec `to`.

## Paysage (terrain)

Le terrain a le format d’AI Desktop Studio (`world.layers` de la scène : heightmap OpenEXR float32,
retouches en deltas compressés, masques, matières de sol, dispersions), donc un agent peut le
construire seul : `terrain.create {size?, resolution?, elevation?, noise?}` (plat, ou des collines
d’un bruit), `terrain.generate {id, seed, kind, scale, octaves, …}`, `terrain.sculpt {id, tool:
raise|lower|smooth|flatten|paintMask, points: [[x, z], …], radius, strength, falloff}` (un trait,
une étape d’annulation), `terrain.setMask`, `terrain.addEdit`, `terrain.setGroundMaterials`,
`terrain.paint {id, channel, points, …}`, `terrain.addScatter` / `updateScatter` /
`paintScatterMask` / `deriveScatterMask`, `terrain.heightAt {x, z}`, `terrain.list`,
`terrain.setLayers` (la liste entière, comme `world.setLayers` d’ADS). `editor.setMode {mode:
'landscape'}` et `terrain.setBrush` préparent le pinceau pour une personne.

## Export d'une scène en glTF

`export_scene { format?: "glb" | "gltf", folder?, download? }` écrit la scène ouverte, modifications
non enregistrées comprises. `folder` l'écrit dans un dossier du projet et ne remplace aucun fichier.
`download: false` la construit seulement. La réponse donne `files`, `written` et `losses` : chaque
perte a sa raison (`reason`), le nom de l'acteur (`actor`) et le champ (`field`). Dites ces pertes à la
personne. Le module `gltfExport` éteint refuse l'action.

## Export web

`export_game` construit un zip jouable dans tout navigateur WebGPU : `index.html`, le moteur (moins
les fichiers que seuls les modules éteints du projet demandent : sans physique, ni son worker ni
son WebAssembly), le runtime du jeu, le contenu du projet et chaque script compilé en JavaScript. `{"download": false}`
se contente de le construire et de le vérifier (un script qui ne compile pas refuse l’export avec
son fichier et sa ligne). Décompressez-le et servez le dossier en HTTP, par exemple `npx serve .`.

## Réglages

| Variable                  | Par défaut     | Rôle                                                                                          |
| ------------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| `T3D_BRIDGE_PORT`         | `5198`         | Port du pont (la page suit avec `?bridgePort=`)                                               |
| `T3D_BRIDGE_TOKEN`        | aucun          | S’il est défini, `/mcp` et `/status` exigent `Authorization: Bearer <jeton>`                  |
| `T3D_PORT`                | `5199`         | Port du serveur de dev de l’éditeur ; le pont laisse entrer cette page et y envoie les agents |
| `T3D_EDITOR_ORIGINS`      | aucune         | Autres origines de la page de l’éditeur, séparées par des virgules                            |
| `T3D_CALL_TIMEOUT_MS`     | `60000`        | Durée d’attente de la réponse de l’éditeur pour un appel                                      |
| `TRILLION3D_COMPILER_BIN` | build du dépôt | Le compilateur natif de modèles, celui du pont                                                |

`T3D_CALL_TIMEOUT_MS` ne peut qu’allonger l’attente : sous `60000`, les attentes qu’une action tient
ouvertes (`task.wait`, `compile.wait`, `job.waitForCloudGeneration`, `skybox.export`, jusqu’à 50 s)
seraient coupées ; le pont garde alors `60000` et le dit au démarrage.

Avec un jeton, donnez-le au client : `claude mcp add --transport http trillion3d
http://127.0.0.1:5198/mcp --header "Authorization: Bearer $T3D_BRIDGE_TOKEN"`. La forme stdio lit
la même variable dans son environnement.

Sécurité : loopback uniquement ; la WebSocket n’accepte que les origines de l’éditeur ; une requête
MCP venue d’une page web d’une autre origine, ou nommant un autre hôte, est refusée ; les envois de
compilation exigent le jeton de session de la page connectée.

## En cas de souci

- **« No Trillion3D Editor page is connected »** : ouvrez http://localhost:5199 (`pnpm dev`) et
  attendez **IA connectée** dans la barre d’état. `bridge_status` le dit.
- **`port 5198 is already in use`** : un pont tourne déjà (`curl http://127.0.0.1:5198/status`).
- **Un appel expire** : l’onglet de l’éditeur est sans doute en arrière-plan, où le navigateur
  suspend le dessin. Ramenez-le au premier plan.
- **Un appel ou un fichier est trop gros** : un message porte au plus 64 Mo (base64 compris).

Le protocole entre la page et le pont est décrit dans `src/mcp/protocol.ts`.
